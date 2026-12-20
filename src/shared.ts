import { ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool, PoolClient } from 'pg';

export const origin = 'https://localhost:3107';
export const db = new Pool({host: '127.0.0.1', port: 55437, user: 'postgres',
  database: 'buysell', password: process.env.DB_PASSWORD});
export const digest = (secret: string) => createHash('sha256').update(secret).digest('hex');

export async function transaction<T>(action: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function checkOrigin(value?: string) {
  if (value !== origin) throw new ForbiddenException();
}
