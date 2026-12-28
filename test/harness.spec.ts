import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { CLOCK, Clock } from '../src/clock/clock';
import { createTestApp, TestAppContext } from './helpers/test-app';

type HeaderSetter = { setHeader(name: string, value: string): unknown };
type CookieReader = { headers: { cookie?: string } };

@Controller('test-cookie')
class CookieProbeController {
  @Get('set/:value')
  set(@Param('value') value: string, @Res({ passthrough: true }) res: HeaderSetter) {
    res.setHeader('Set-Cookie', `session=${value}; Path=/; HttpOnly`);
    return { set: value };
  }

  @Get('echo')
  echo(@Req() req: CookieReader) {
    return { cookie: req.headers.cookie ?? '' };
  }
}

describe('Test harness', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp({
      initialTime: new Date('2026-12-27T08:00:00.000Z'),
      controllers: [CookieProbeController],
    });
  });
  afterAll(async () => { await ctx.close(); });

  it('advances the injected controllable clock deterministically', () => {
    const clock = ctx.app.get<Clock>(CLOCK);
    expect(clock.now().toISOString()).toBe('2026-12-27T08:00:00.000Z');
    ctx.clock.advanceSeconds(30);
    expect(clock.now().toISOString()).toBe('2026-12-27T08:00:30.000Z');
    ctx.clock.advanceHours(8);
    expect(clock.now().toISOString()).toBe('2026-12-27T16:00:30.000Z');
  });

  it('reaches and clears the local Mailpit inbox', async () => {
    await ctx.mailpit.clear();
    expect(await ctx.mailpit.listMessages()).toEqual([]);
  });

  it('isolates cookies between two independent browser agents', async () => {
    const browserA = ctx.createAgent();
    const browserB = ctx.createAgent();
    await browserA.get('/test-cookie/set/lena').expect(200);
    await browserB.get('/test-cookie/set/bob').expect(200);
    expect((await browserA.get('/test-cookie/echo').expect(200)).body).toEqual({ cookie: 'session=lena' });
    expect((await browserB.get('/test-cookie/echo').expect(200)).body).toEqual({ cookie: 'session=bob' });
  });
});
