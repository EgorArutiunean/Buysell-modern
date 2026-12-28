import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Response body returned when both the API process and PostgreSQL are reachable.
 */
export const HealthOkResponseSchema = z
  .object({
    status:   z.literal('ok').describe('Overall API status indicator.').meta({ example: 'ok' }),
    database: z.literal('up').describe('PostgreSQL connectivity status indicator.').meta({ example: 'up' }),
  })
  .describe('Successful health check payload.')
  .meta({
    id:      'HealthOkResponse',
    example: { status: 'ok', database: 'up' },
  });

/**
 * Response body returned when PostgreSQL cannot be reached.
 */
export const HealthDegradedResponseSchema = z
  .object({
    status:   z.literal('error').describe('Overall API status indicator.').meta({ example: 'error' }),
    database: z.literal('down').describe('PostgreSQL connectivity status indicator.').meta({ example: 'down' }),
  })
  .describe('Degraded health check payload when the database check fails.')
  .meta({
    id:      'HealthDegradedResponse',
    example: { status: 'error', database: 'down' },
  });

/**
 * OpenAPI DTO for a healthy GET /health response.
 */
export class HealthOkResponseDto extends createZodDto(HealthOkResponseSchema) {}

/**
 * OpenAPI DTO for a degraded GET /health response.
 */
export class HealthDegradedResponseDto extends createZodDto(HealthDegradedResponseSchema) {}
