import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { mountSwaggerIfEnabled } from './openapi/openapi.document';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  mountSwaggerIfEnabled(app);
  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
