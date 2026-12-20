import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { verify } from 'argon2';
import { entityCode, codeFormats } from '../src/entity-code';
import { Pool } from 'pg';

const origin = 'https://localhost:3107';
const inbox = 'http://localhost:18027/api/v1';
const db = new Pool({host: '127.0.0.1', port: 55437, user: 'postgres',
  password: process.env.DB_PASSWORD, database: 'buysell'});
test.afterAll(() => db.end());

test('entity codes stay unique and grow beyond six digits', () => {
  const prefixes = Object.values(codeFormats).map(format => format.prefix);
  expect(new Set(prefixes).size).toBe(prefixes.length);
  expect(entityCode('user','1')).toBe('US000001');
  expect(entityCode('user','1000000')).toBe('US1000000');
});

for (const name of ['Ana', 'Ben']) {
  test(name + ' registers and confirms the emailed link', async ({page, request}) => {
    const email = name.toLowerCase() + '+' + randomUUID() + '@example.test';
    await page.goto(origin);
    await page.getByLabel('Name', {exact: true}).fill(name);
    await page.getByLabel('Email').fill(email.toUpperCase());
    await page.getByLabel('Password').fill('synthetic test password');
    await page.getByRole('button').click();
    await expect(page.getByRole('status')).toContainText('check your email');
    const messages = await (await request.get(inbox + '/messages?limit=100')).json();
    const mail = messages.messages.find((m: {To: {Address: string}[]}) => m.To[0].Address === email);
    const {Text} = await (await request.get(inbox + '/message/' + mail.ID)).json();
    await page.goto(Text.trim());
    const account = (await db.query('SELECT id,email_verified_at FROM users WHERE email=$1',[email])).rows[0];
    expect(account.email_verified_at).toBeNull();
    expect(Number(account.id)).toBeGreaterThan(1);
    const repeat = await request.post(origin + '/api/register', {headers: {origin},
      data: {name, email, password: 'another password'}});
    expect(repeat.ok()).toBe(true);
    const {rows: [credential]} = await db.query('SELECT password_hash FROM user_passwords WHERE user_id=$1',[account.id]);
    expect(await verify(credential.password_hash,'synthetic test password')).toBe(true);
    if (name === 'Ben') {
      await db.query("UPDATE user_action_tokens SET expires_at=now() WHERE user_id=$1",[account.id]);
      await page.getByRole('button').click();
      await expect(page.getByRole('status')).toContainText('expired');
      const unchanged = await db.query('SELECT email_verified_at FROM users WHERE id=$1',[account.id]);
      expect(unchanged.rows[0].email_verified_at).toBeNull();
      await db.query("UPDATE user_action_tokens SET expires_at=now()+interval '1 hour' WHERE user_id=$1",[account.id]);
    }
    await page.getByRole('button').click();
    await expect(page.getByRole('status')).toHaveText('Your email is verified.');
    await page.getByRole('button').click();
    await expect(page.getByRole('status')).toContainText('already used');
    const audit = await db.query('SELECT summary FROM audit_entries WHERE record_id=$1',[account.id]);
    expect(audit.rows).toEqual([{summary: 'Confirmed registration for ' + name}]);
    const roles = await db.query('SELECT role_code FROM user_roles WHERE user_id=$1',[account.id]);
    expect(roles.rows).toEqual([]);
  });
}
