import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, createHash } from 'node:crypto';
import { hash, argon2id } from 'argon2';
import { Pool, PoolClient } from 'pg';
import { entityCode } from './entity-code';
import { createTransport } from 'nodemailer';

export const origin = 'https://localhost:3107';
const db = new Pool({host: '127.0.0.1', port: 55437, user: 'postgres',
  database: 'buysell', password: process.env.DB_PASSWORD});
const smtp = createTransport({host: '127.0.0.1', port: 11027, secure: false,
  connectionTimeout: 5000, socketTimeout: 5000});
const digest = (secret: string) => createHash('sha256').update(secret).digest('hex');

async function transaction(action: (client: PoolClient) => Promise<void>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await action(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

@Injectable()
export class Accounts {
  async register(body: Record<string, unknown>) {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const password = body?.password;
    if (!name || name.length > 200 || email.length > 254 ||
        !/^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(email) ||
        typeof password !== 'string' || !password || password.length > 1024) {
      throw new BadRequestException('Enter a name, email address and password.');
    }
    const passwordHash = await hash(password, {type: argon2id, memoryCost: 19456,
      timeCost: 2, parallelism: 1});
    await transaction(async client => {
      const sequence = await client.query("SELECT nextval('user_codes') AS number");
      const code = entityCode('user', sequence.rows[0].number);
      const account = await client.query(
        'INSERT INTO users (code,name,email) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id',
        [code,name,email]);
      if (!account.rowCount) return;
      const id = account.rows[0].id;
      await client.query('INSERT INTO user_passwords (user_id,password_hash) VALUES ($1,$2)', [id,passwordHash]);
      const secret = randomBytes(32).toString('hex');
      await client.query(`INSERT INTO user_action_tokens (user_id,purpose,email,token_hash,expires_at)
        SELECT $1,'verify_email',$2,$3,now()+make_interval(secs=>verification_seconds) FROM auth_settings`,
        [id,email,digest(secret)]);
      try {
        await smtp.sendMail({from: 'accounts@buysell.test', to: {name: '', address: email},
          subject: 'Verify your BuySell email', text: origin + '/verify#' + secret});
      } catch {
        throw new ServiceUnavailableException('Email could not be delivered. Try again.');
      }
    });
    return {message: 'If this address is new, check your email for a verification link.'};
  }

  async verify(secret: unknown) {
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) {
      throw new BadRequestException('Invalid verification link.');
    }
    await transaction(async client => {
      const account = await client.query(`WITH consumed AS (
        UPDATE user_action_tokens SET used_at=now()
        WHERE token_hash=$1 AND purpose='verify_email' AND used_at IS NULL AND expires_at>now()
        RETURNING user_id,email)
        UPDATE users u SET email_verified_at=now(), updated_at=now() FROM consumed c
        WHERE u.id=c.user_id AND u.email=c.email AND u.email_verified_at IS NULL RETURNING u.id,u.name`,
        [digest(secret)]);
      if (!account.rowCount) throw new BadRequestException('This link has expired or was already used.');
      const {id,name} = account.rows[0];
      await client.query(`INSERT INTO audit_entries (entry_type,module,summary,record_type,record_id)
        VALUES ('notification','users',$1,'user',$2)`, ['Confirmed registration for ' + name,id]);
    });
    return {message: 'Your email is verified.'};
  }
}
