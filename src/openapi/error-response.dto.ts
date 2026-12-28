import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Describes a single field-level validation issue emitted by ZodValidationPipe.
 */
export const ValidationIssueSchema = z
  .object({
    code:    z.string().describe('Machine-readable Zod issue code (for example `too_small` or `unrecognized_keys`).'),
    path:    z.array(z.union([z.string(), z.number()])).describe('JSON path segments pointing to the invalid field.'),
    message: z.string().describe('Human-readable explanation of why the field failed validation.'),
  })
  .describe('One validation error entry inside an error response.')
  .meta({
    id:      'ValidationIssue',
    example: {
      code:    'too_small',
      path:    ['password'],
      message: 'Too small: expected string to have >=8 characters',
    },
  });

/**
 * Shared API error shape covering both NestJS HTTP exceptions and Zod validation failures.
 */
export const ErrorResponseSchema = z
  .object({
    statusCode: z.number().int().describe('HTTP status code matching the response status.').meta({ example: 400 }),
    message:    z
      .union([z.string(), z.array(z.string())])
      .describe('Summary message or list of messages describing the failure.')
      .meta({ example: 'Validation failed' }),
    error:      z.string().optional().describe('Standard HTTP reason phrase when returned by NestJS exceptions.'),
    errors:     z
      .array(ValidationIssueSchema)
      .optional()
      .describe('Structured validation issues included on Zod request-validation failures.'),
  })
  .describe('Standard JSON error body returned on 4xx and 5xx responses.')
  .meta({
    id:      'ErrorResponse',
    example: {
      statusCode: 400,
      message:    'Validation failed',
      errors:     [
        {
          code:    'too_small',
          path:    ['password'],
          message: 'Too small: expected string to have >=8 characters',
        },
      ],
    },
  });

/**
 * OpenAPI DTO for standard API error responses.
 */
export class ErrorResponseDto extends createZodDto(ErrorResponseSchema) {}
