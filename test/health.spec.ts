import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, TestAppContext } from './helpers/test-app';

describe('GET /health', () => {
  let ctx: TestAppContext;

  beforeAll(async () => { ctx = await createTestApp(); });
  afterAll(async () => { await ctx.close(); });

  it('returns 200 when PostgreSQL responds to SELECT 1', async () => {
    const res = await ctx.createAgent().get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up' });
  });

  it('returns 503 when the database check fails', async () => {
    jest.spyOn(ctx.app.get(PrismaService), '$queryRaw').mockRejectedValueOnce(new Error('db down'));
    const res = await ctx.createAgent().get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error', database: 'down' });
  });
});
