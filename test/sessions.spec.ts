import { test, expect, type Browser } from '@playwright/test';
import { entityCode } from '../src/entity-code';
import { Pool } from 'pg';
import { randomBytes, randomUUID, createHash } from 'node:crypto';

const origin = 'https://localhost:3107';
const db = new Pool({host: '127.0.0.1', port: 55437, user: 'postgres',
  database: 'buysell', password: process.env.DB_PASSWORD});
test.afterAll(() => db.end());

async function user(name: string) {
  const sequence = await db.query("SELECT nextval('user_codes') AS number");
  const {rows} = await db.query(`INSERT INTO users (code,name,email,email_verified_at)
    VALUES ($3,$1,$2,now()) RETURNING id`,
    [name,randomUUID()+'@example.test', entityCode('user',sequence.rows[0].number)]);
  return rows[0].id;
}

async function device(browser: Browser, id: string, label: string) {
  const secret = randomBytes(32).toString('hex');
  const hash = createHash('sha256').update(secret).digest('hex');
  const {rows} = await db.query(`INSERT INTO user_sessions (user_id,device_label,token_hash,expires_at)
    SELECT $1,$2,$3,now()+make_interval(secs=>session_seconds) FROM auth_settings RETURNING id`,[id,label,hash]);
  const context = await browser.newContext({ignoreHTTPSErrors:true});
  await context.addCookies([{name:'__Host-buysell', value:secret, url:origin, secure:true, httpOnly:true, sameSite:'Lax'}]);
  return {context, page:await context.newPage(), id:rows[0].id};
}

test('each account sees only its usable browsers and logout revokes one', async ({browser}) => {
  const ana = await user('Ana');
  const a = await device(browser,ana,'Ana A');
  const b = await device(browser,ana,'Ana B');
  const ben = await device(browser,await user('Ben'),'Ben A');
  await a.page.goto(origin+'/account');
  await expect(a.page.getByRole('listitem')).toHaveCount(2);
  await expect(a.page.getByRole('list')).toContainText('Ana A');
  await expect(a.page.getByRole('list')).toContainText('Ana B');
  const listing = await (await a.context.request.get(origin+'/api/me/sessions')).json();
  expect(Object.keys(listing.sessions[0]).sort()).toEqual(['created_at','device_label','last_seen_at']);
  await db.query("UPDATE user_sessions SET last_seen_at=now()-interval '4 minutes' WHERE id=$1",[a.id]);
  const fresh = await (await a.context.request.get(origin+'/api/me/sessions')).json();
  const again = await (await a.context.request.get(origin+'/api/me/sessions')).json();
  expect(fresh).toEqual(again);
  const last = fresh.sessions.find((s: {device_label: string}) => s.device_label === 'Ana A').last_seen_at;
  expect(Date.now()-Date.parse(last)).toBeLessThan(10000);
  const saved = await a.context.cookies();
  await a.page.getByRole('button').click();
  await expect(a.page.getByRole('status')).toHaveText('Sign-in required.');
  expect(await a.context.cookies()).toHaveLength(0);
  await a.context.addCookies(saved);
  expect((await a.context.request.get(origin+'/api/me/sessions')).status()).toBe(401);
  await b.page.goto(origin+'/account');
  await expect(b.page.getByRole('listitem')).toHaveCount(1);
  await expect(b.page.getByRole('listitem')).toContainText('Ana B');
  await ben.page.goto(origin+'/account');
  await expect(ben.page.getByRole('listitem')).toHaveCount(1);
  await expect(ben.page.getByRole('listitem')).toContainText('Ben A');
  for (const condition of ["expires_at=now()", "last_seen_at=now()-interval '9 hours'"]) {
    const stale = await device(browser,ana,'Old browser');
    await db.query('UPDATE user_sessions SET '+condition+' WHERE id=$1',[stale.id]);
    expect((await stale.context.request.get(origin+'/api/me/sessions')).status()).toBe(401);
    await stale.context.close();
  }
  await db.query('UPDATE users SET is_active=false WHERE id=$1',[ana]);
  expect((await b.context.request.get(origin+'/api/me/sessions')).status()).toBe(401);
  await db.query('UPDATE users SET is_active=true WHERE id=$1',[ana]);
  expect((await b.context.request.get(origin+'/api/me/sessions')).status()).toBe(401);
  await Promise.all([a.context.close(),b.context.close(),ben.context.close()]);
});
