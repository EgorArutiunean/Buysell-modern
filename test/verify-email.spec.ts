import { ActionTokenService, hashActionToken } from '../src/auth/action-token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, TestAppContext } from './helpers/test-app';

const INITIAL_TIME    = new Date('2026-12-27T08:00:00.000Z');
const ONE_HOUR_MS     = 3600 * 1000;
const INVALID_MESSAGE = 'Verification link is invalid or has expired.';
const CONFIRMED_BODY  = { message: 'Email confirmed. You can now sign in.', redirectTo: '/sign-in' };

async function extractToken(ctx: TestAppContext): Promise<string> {
  const messages = await ctx.mailpit.listMessages();
  expect(messages).toHaveLength(1);
  const detail = await ctx.mailpit.getMessage(messages[0].ID);
  const text   = typeof detail.Text === 'string' ? detail.Text : '';
  const match  = text.match(/token=([^&\s]+)/);
  expect(match).not.toBeNull();
  return decodeURIComponent(match![1]);
}

async function registerAccount(ctx: TestAppContext, email: string) {
  const res = await ctx.createAgent()
    .post('/api/auth/register')
    .send({ email, password: 'correct horse battery staple' });
  expect(res.status).toBe(201);
  return res;
}

describe('POST /api/auth/verify-email', () => {
  let ctx:          TestAppContext;
  let prisma:       PrismaService;
  let actionTokens: ActionTokenService;

  beforeAll(async () => {
    ctx          = await createTestApp({ initialTime: INITIAL_TIME });
    prisma       = ctx.app.get(PrismaService);
    actionTokens = ctx.app.get(ActionTokenService);
  });

  afterAll(async () => { await ctx.close(); });

  beforeEach(async () => {
    ctx.clock.set(INITIAL_TIME);
    await prisma.$executeRawUnsafe('TRUNCATE TABLE user_action_tokens, user_passwords, users RESTART IDENTITY CASCADE');
    await prisma.$executeRawUnsafe('ALTER SEQUENCE entity_code_us_seq RESTART WITH 1');
    await ctx.mailpit.clear();
  });

  it('confirms an emailed verification link from a second browser', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    ctx.clock.advanceSeconds(600);
    const expectedNow = ctx.clock.now();
    const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).toEqual(CONFIRMED_BODY);
    const user = await prisma.user.findUnique({ where: { email: 'lena@example.com' }, include: { actionTokens: true } });
    expect(user!.emailVerifiedAt!.getTime()).toBe(expectedNow.getTime());
    expect(user!.isActive).toBe(true);
    expect(user!.updatedAt!.getTime()).toBe(expectedNow.getTime());
    expect(user!.actionTokens[0].usedAt!.getTime()).toBe(expectedNow.getTime());
  });

  it('consumes the token on the first confirmation and rejects the replay', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    const browser = ctx.createAgent();
    const first = await browser.post('/api/auth/verify-email').send({ token });
    expect(first.status).toBe(200);
    expect(first.body).toEqual(CONFIRMED_BODY);
    const second = await browser.post('/api/auth/verify-email').send({ token });
    expect(second.status).toBe(400);
    expect(second.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });
  });

  it('allows only one of two concurrent confirmations of the same token', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    const agents = [ctx.createAgent(), ctx.createAgent()];
    const results = await Promise.all(agents.map((agent) => agent.post('/api/auth/verify-email').send({ token })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
    expect(results.find((result) => result.status === 200)!.body).toEqual(CONFIRMED_BODY);
    const user = await prisma.user.findUnique({ where: { email: 'lena@example.com' }, include: { actionTokens: true } });
    expect(user!.actionTokens[0].usedAt).not.toBeNull();
  });

  it('rejects a token at or after its expiry without consuming it', async () => {
    const reg = await registerAccount(ctx, 'lena@example.com');
    const userId = BigInt(reg.body.user.id);
    const token = await extractToken(ctx);
    ctx.clock.advanceSeconds(ONE_HOUR_MS / 1000);
    const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });
    const tokenRow = await prisma.userActionToken.findFirst({ where: { tokenHash: hashActionToken(token) } });
    expect(tokenRow!.usedAt).toBeNull();
    // The rejected confirmation must leave the registered user unverified.
    const user = await prisma.user.findUnique({ where: { id: userId } });
    expect(user).not.toBeNull();
    expect(user!.emailVerifiedAt).toBeNull();
  });

  it('rejects unknown, wrong-purpose, and superseded tokens without verifying the user', async () => {
    const unknown = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token: 'not-a-real-token' });
    expect(unknown.status).toBe(400);
    expect(unknown.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });

    const reg = await registerAccount(ctx, 'lena@example.com');
    const userId = BigInt(reg.body.user.id);
    const token = await extractToken(ctx);
    await prisma.userActionToken.create({
      data: { userId, purpose: 'reset_password', email: 'lena@example.com', tokenHash: hashActionToken('reset-token'), createdAt: INITIAL_TIME, expiresAt: new Date(INITIAL_TIME.getTime() + ONE_HOUR_MS) },
    });
    const wrongPurpose = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token: 'reset-token' });
    expect(wrongPurpose.status).toBe(400);
    expect(wrongPurpose.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });

    // A newer link for the same address supersedes the first one.
    await actionTokens.issueVerificationToken(userId, 'lena@example.com');
    const superseded = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token });
    expect(superseded.status).toBe(400);
    expect(superseded.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });

    const user = await prisma.user.findUnique({ where: { email: 'lena@example.com' } });
    expect(user!.emailVerifiedAt).toBeNull();
  });

  it('rejects invalid request bodies without verifying the user', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    // The extra-field case uses a valid token; the schema rejects the extra property.
    for (const body of [{}, { token: '' }, { token: 123 }, { token, extra: 1 }, []]) {
      const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send(body);
      expect(res.status).toBe(400);
    }
    const user = await prisma.user.findUnique({ where: { email: 'lena@example.com' } });
    expect(user!.emailVerifiedAt).toBeNull();
  });

  it('updates the user email when the verification token email holds a new address', async () => {
    const reg = await registerAccount(ctx, 'lena@example.com');
    const userId = BigInt(reg.body.user.id);
    const issued = await actionTokens.issueVerificationToken(userId, 'new-address@example.com');
    const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token: issued.rawToken });
    expect(res.status).toBe(200);
    const user = await prisma.user.findUnique({ where: { email: 'new-address@example.com' } });
    expect(user).not.toBeNull();
    expect(user!.emailVerifiedAt).not.toBeNull();
  });

  it('keeps an inactive user inactive after confirmation', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    await prisma.user.update({ where: { email: 'lena@example.com' }, data: { isActive: false } });
    const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token });
    expect(res.status).toBe(200);
    const user = await prisma.user.findUnique({ where: { email: 'lena@example.com' } });
    expect(user!.isActive).toBe(false);
    expect(user!.emailVerifiedAt).not.toBeNull();
  });

  it('rolls back atomically when the token email is already owned by another account', async () => {
    await registerAccount(ctx, 'lena@example.com');
    const token = await extractToken(ctx);
    await registerAccount(ctx, 'bob@example.com');
    const tokenRow = await prisma.userActionToken.findFirst({ where: { tokenHash: hashActionToken(token) } });
    await prisma.userActionToken.update({ where: { id: tokenRow!.id }, data: { email: 'bob@example.com' } });
    const res = await (await ctx.createAgent()).post('/api/auth/verify-email').send({ token });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ statusCode: 400, message: INVALID_MESSAGE });
    const lena = await prisma.user.findUnique({ where: { email: 'lena@example.com' } });
    expect(lena!.email).toBe('lena@example.com');
    expect(lena!.emailVerifiedAt).toBeNull();
    const row = await prisma.userActionToken.findFirst({ where: { tokenHash: hashActionToken(token) } });
    expect(row!.usedAt).toBeNull();
  });
});
