import { Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock/clock';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports:     [PrismaModule],
  controllers: [HealthController],
  providers:   [{ provide: CLOCK, useClass: SystemClock }],
  exports:     [CLOCK],
})
export class AppModule {}
