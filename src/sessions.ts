import { Controller, Get, Headers, Injectable, Post, Res, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { checkOrigin, digest, transaction, db } from './shared';
import type { PoolClient } from 'pg';

const cookieName = '__Host-buysell';
function browserHash(cookies = '') {
  const secret = cookies.split(';').map(item => item.trim())
    .find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (!secret) throw new UnauthorizedException();
  return digest(secret);
}

@Injectable()
export class Sessions {
  private timer?: NodeJS.Timeout;

  onModuleInit() {
    const prune = () => db.query(`DELETE FROM user_sessions s USING auth_settings a
      WHERE least(s.revoked_at,s.expires_at,s.last_seen_at+make_interval(secs=>a.idle_seconds))
        <= now()-make_interval(days=>a.retention_days)`)
      .catch(() => console.error('Session cleanup failed.'));
    void prune();
    this.timer = setInterval(prune, 3600000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async caller(db: PoolClient, cookies?: string) {
    const locked = await db.query('SELECT id FROM user_sessions WHERE token_hash=$1 FOR UPDATE',
      [browserHash(cookies)]);
    if (!locked.rowCount) throw new UnauthorizedException();
    const result = await db.query('SELECT id,user_id FROM usable_sessions WHERE id=$1',[locked.rows[0].id]);
    if (!result.rowCount) throw new UnauthorizedException();
    return result.rows[0];
  }

  list(cookies?: string) {
    return transaction(async db => {
      const caller = await this.caller(db,cookies);
      await db.query(`UPDATE user_sessions SET last_seen_at=now()
        WHERE id=$1 AND last_seen_at <= now()-interval '3 minutes'`,[caller.id]);
      const result = await db.query(`SELECT device_label,created_at,last_seen_at FROM usable_sessions
        WHERE user_id=$1 ORDER BY created_at DESC,id DESC`,[caller.user_id]);
      return {sessions: result.rows};
    });
  }

  revoke(cookies?: string) {
    return transaction(async db => {
      const caller = await this.caller(db,cookies);
      await db.query('UPDATE user_sessions SET revoked_at=now() WHERE id=$1',[caller.id]);
    });
  }
}

@Controller('/api/me')
export class SessionController {
  constructor(private readonly sessions: Sessions) {}

  @Get('sessions')
  async list(@Headers('cookie') cookies: string, @Res() response: Response) {
    response.set('Cache-Control','no-store').json(await this.sessions.list(cookies));
  }

  @Post('logout')
  async logout(@Headers('origin') origin: string, @Headers('cookie') cookies: string,
    @Res() response: Response) {
    checkOrigin(origin);
    await this.sessions.revoke(cookies);
    response.clearCookie(cookieName,{path: '/', secure: true, httpOnly: true, sameSite: 'lax'});
    response.status(204).end();
  }
}
