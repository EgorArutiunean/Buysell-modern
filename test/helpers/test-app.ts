import 'dotenv/config';
import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CLOCK, Clock } from '../../src/clock/clock';
import { MailpitClient } from './mailpit';

export class TestClock implements Clock {
  private current: Date;

  constructor(initial: Date = new Date('2026-12-27T08:00:00.000Z')) {
    this.current = new Date(initial.getTime());
  }

  now(): Date { return new Date(this.current.getTime()); }
  set(date: Date): void { this.current = new Date(date.getTime()); }
  advanceMs(ms: number): void { this.current = new Date(this.current.getTime() + ms); }
  advanceSeconds(seconds: number): void { this.advanceMs(seconds * 1000); }
  advanceHours(hours: number): void { this.advanceMs(hours * 3600 * 1000); }
}

export interface TestAppContext {
  app:         INestApplication;
  clock:       TestClock;
  mailpit:     MailpitClient;
  createAgent: () => ReturnType<typeof request.agent>;
  close:       () => Promise<void>;
}

export async function createTestApp(
  options: { initialTime?: Date; controllers?: Type[] } = {},
): Promise<TestAppContext> {
  const clock     = new TestClock(options.initialTime);
  const mailpit   = new MailpitClient();
  const moduleRef = await Test.createTestingModule({
    imports:     [AppModule],
    controllers: options.controllers ?? [],
  }).overrideProvider(CLOCK).useValue(clock).compile();
  const app       = moduleRef.createNestApplication();
  await app.init();
  return {
    app,
    clock,
    mailpit,
    createAgent: () => request.agent(app.getHttpServer()),
    close:       () => app.close(),
  };
}
