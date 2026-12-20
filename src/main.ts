import 'reflect-metadata';
import { Body, Controller, ForbiddenException, Get, Headers, Module, Post, Res } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Response } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Accounts, origin } from './accounts';

function checkOrigin(value?: string) {
  if (value !== origin) throw new ForbiddenException();
}

@Controller()
class RegistrationController {
  constructor(private readonly accounts: Accounts) {}

  @Get(['/', '/verify'])
  page(@Res() response: Response) {
    response.sendFile(resolve('web/index.html'));
  }

  @Get('/app.js')
  script(@Res() response: Response) {
    response.sendFile(resolve('dist/app.js'));
  }

  @Post('/api/register')
  register(@Headers('origin') source: string, @Body() body: Record<string, unknown>) {
    checkOrigin(source);
    return this.accounts.register(body);
  }

  @Post('/api/verify')
  verify(@Headers('origin') source: string, @Body() body: {token?: unknown}) {
    checkOrigin(source);
    return this.accounts.verify(body?.token);
  }
}

@Module({controllers: [RegistrationController], providers: [Accounts]})
class App {}

async function start() {
  const app = await NestFactory.create(App, {httpsOptions: {
    cert: readFileSync('.local/localhost.pem'), key: readFileSync('.local/localhost-key.pem')
  }});
  await app.listen(3107, '127.0.0.1');
}
void start();
