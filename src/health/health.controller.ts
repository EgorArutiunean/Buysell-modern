import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { PrismaService } from '../prisma/prisma.service';
import { HealthDegradedResponseDto, HealthOkResponseDto } from './health.dto';

/**
 * Readiness endpoint checking API liveness and PostgreSQL connectivity.
 */
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    operationId: 'checkHealth',
    summary:     'Check API and database health',
    description: 'Runs a lightweight PostgreSQL check (`SELECT 1`). Returns 200 when both API and database are reachable, or 503 when PostgreSQL cannot be reached.',
  })
  @ZodResponse({
    status:      200,
    description: 'API and PostgreSQL are reachable.',
    type:        HealthOkResponseDto,
  })
  @ApiServiceUnavailableResponse({
    description: 'PostgreSQL is unreachable.',
    type:        HealthDegradedResponseDto,
    example:     { status: 'error', database: 'down' },
  })
  async check(): Promise<HealthOkResponseDto> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
  }
}
