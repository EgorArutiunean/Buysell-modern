import { ActionTokenService, hashActionToken } from '../src/auth/action-token.service';
import { PasswordService } from '../src/auth/password.service';
import { MailService } from '../src/mail/mail.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, TestAppContext } from './helpers/test-app';

const INITIAL_TIME = new Date('2026-12-27T08:00:00.000Z');
const ONE_HOUR_MS  = 3600 * 1000;

async function extractVerificationLink(ctx: TestAppContext): Promise<{ url: string; rawToken: string }> {
  const messages = await ctx.mailpit.listMessages();
  expect(messages).toHaveLength(1);
  const detail   = await ctx.mailpit.getMessage(messages[0].ID);
  const text     = typeof detail.Text === 'string' ? detail.Text : '';
  const match    = text.match(/https?:\/\/[^\s]+\/auth\/verify-email\?token=([^\s]+)/);
  expect(match).not.toBeNull();
  return { url: match![0], rawToken: decodeURIComponent(match![1]) };
}

describe('POST /api/auth/register', () => {
  let ctx:          TestAppContext;
  let prisma:       PrismaService;
  let passwords:    PasswordService;
  let actionTokens: ActionTokenService;

  beforeAll(async () => {
    ctx          = await createTestApp({ initialTime: INITIAL_TIME });
    prisma       = ctx.app.get(PrismaService);
    passwords    = ctx.app.get(PasswordService);
    actionTokens = ctx.app.get(ActionTokenService);
  });

  afterAll(async () => { await ctx.close(); });

  beforeEach(async () => {
    ctx.clock.set(INITIAL_TIME);
    await prisma.$executeRawUnsafe('TRUNCATE TABLE user_action_tokens, user_passwords, users RESTART IDENTITY CASCADE');
    await prisma.$executeRawUnsafe('ALTER SEQUENCE entity_code_us_seq RESTART WITH 1');
    await ctx.mailpit.clear();
  });

  it('registers Lena with email and password only and sends a verification email without creating a session', async () => {
    const plainPassword = 'correct horse battery staple';
    const browser       = ctx.createAgent();
    const res           = await browser
      .post('/api/auth/register')
      .send({ email: 'Lena@Example.com', password: plainPassword });

    expect(res.status).toBe(201);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toEqual({
      message: 'Check your email to confirm your account.',
      user:    { id: '2', code: 'US000001', email: 'lena@example.com', isActive: true, emailVerifiedAt: null },
    });
    expect(await prisma.user.findUnique({ where: { id: 1n } })).toBeNull();

    const user = await prisma.user.findUnique({
      where:   { email: 'lena@example.com' },
      include: { password: true, actionTokens: true },
    });
    expect(user).not.toBeNull();
    expect(user!.name).toBeNull();
    expect(user!.isActive).toBe(true);
    expect(user!.emailVerifiedAt).toBeNull();
    expect(user!.createdAt.toISOString()).toBe(INITIAL_TIME.toISOString());

    // Password is stored only as an OWASP-minimum Argon2id hash.
    const storedHash = user!.password!.passwordHash;
    expect(storedHash).not.toContain(plainPassword);
    expect(storedHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(passwords.verify(storedHash, plainPassword)).resolves.toBe(true);

    // Verification email carries a raw token whose SHA-256 hash matches the DB row.
    const messages = await ctx.mailpit.listMessages();
    expect(messages[0].To.map((recipient) => recipient.Address)).toContain('lena@example.com');
    const { url, rawToken } = await extractVerificationLink(ctx);
    expect(url.startsWith('http://127.0.0.1:3000/auth/verify-email?token=')).toBe(true);

    expect(user!.actionTokens).toHaveLength(1);
    const token = user!.actionTokens[0];
    expect(token.purpose).toBe('verify_email');
    expect(token.email).toBe('lena@example.com');
    expect(token.tokenHash).not.toBe(rawToken);
    expect(token.tokenHash).toBe(hashActionToken(rawToken));
    expect(token.usedAt).toBeNull();
    expect(token.expiresAt.getTime()).toBe(INITIAL_TIME.getTime() + ONE_HOUR_MS);
  });

  it('rejects duplicate emails regardless of capitalization and sends no second email', async () => {
    await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'Lena@Example.com', password: 'correct horse battery staple' })
      .expect(201);

    const dup = await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'LENA@example.com', password: 'another valid password' });

    expect(dup.status).toBe(409);
    expect(dup.headers['set-cookie']).toBeUndefined();
    expect(await prisma.user.count()).toBe(1);
    expect(await ctx.mailpit.listMessages()).toHaveLength(1);
  });

  it('validates input strictly and rejects unexpected fields', async () => {
    const cases = [
      { password: 'valid password' },
      { email: 'not-an-email', password: 'valid password' },
      { email: '<lena@example.com>', password: 'valid password' },
      { email: 'lena@example.com,other@example.com', password: 'valid password' },
      { email: 'lena..a@example.com', password: 'valid password' },
      { email: '.lena@example.com', password: 'valid password' },
      { email: 'lena@example..com', password: 'valid password' },
      { email: 'lena@example.com' },
      { email: 'lena@example.com', password: 'short' },
      { email: 'lena@example.com', password: 'a'.repeat(129) },
      { email: 'lena@example.com', password: 'valid password', name: 'Lena' },
      { email: 'lena@example.com', password: 'valid password', confirmPassword: 'valid password' },
    ];

    for (const payload of cases) {
      const res = await ctx.createAgent().post('/api/auth/register').send(payload);
      expect(res.status).toBe(400);
    }

    expect(await prisma.user.count()).toBe(0);
    expect(await ctx.mailpit.listMessages()).toHaveLength(0);
  });

  it('preserves leading and trailing spaces in passwords and increments US codes', async () => {
    const spacedPassword = '  pass  ';
    await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'lena@example.com', password: spacedPassword })
      .expect(201);

    const second = await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'bob@example.com', password: 'second valid password' })
      .expect(201);

    expect(second.body.user.code).toBe('US000002');
    const lena = await prisma.user.findUnique({ where: { email: 'lena@example.com' }, include: { password: true } });
    await expect(passwords.verify(lena!.password!.passwordHash, spacedPassword)).resolves.toBe(true);
    await expect(passwords.verify(lena!.password!.passwordHash, spacedPassword.trim())).resolves.toBe(false);
  });

  it('invalidates prior unused tokens atomically even under concurrent re-issuance', async () => {
    const created = await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'lena@example.com', password: 'correct horse battery staple' })
      .expect(201);

    ctx.clock.advanceSeconds(600);
    const reissuedAt = ctx.clock.now();
    const userId     = BigInt(created.body.user.id);
    await Promise.all([
      actionTokens.issueVerificationToken(userId, 'lena@example.com'),
      actionTokens.issueVerificationToken(userId, 'lena@example.com'),
    ]);

    const rows   = await prisma.userActionToken.findMany({ orderBy: { id: 'asc' } });
    const active = rows.filter((row) => row.usedAt === null);
    expect(rows).toHaveLength(3);
    expect(active).toHaveLength(1);
    expect(rows[0].usedAt?.toISOString()).toBe(reissuedAt.toISOString());
    expect(active[0].expiresAt.getTime()).toBe(reissuedAt.getTime() + ONE_HOUR_MS);
  });

  it('removes the unverified user when SMTP delivery fails so registration can be retried', async () => {
    const mail = ctx.app.get(MailService);
    jest.spyOn(mail, 'sendVerificationEmail').mockRejectedValueOnce(new Error('smtp down'));

    const failed = await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'lena@example.com', password: 'correct horse battery staple' });

    expect(failed.status).toBe(500);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.userPassword.count()).toBe(0);
    expect(await prisma.userActionToken.count()).toBe(0);

    await ctx.createAgent()
      .post('/api/auth/register')
      .send({ email: 'lena@example.com', password: 'correct horse battery staple' })
      .expect(201);
  });
});
