import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

export const SWAGGER_UI_PATH   = 'api/docs';
export const SWAGGER_JSON_PATH = 'api/docs-json';

const API_DESCRIPTION = [
  'HTTP API contract for the BuySell Modern NestJS backend.',
  '',
  '## Conventions for Frontend and AI Agents',
  '',
  '- **Authentication (`cookieAuth`):** Protected endpoints use an `HttpOnly` cookie named `session`. Browser clients must send requests with `credentials: \'include\'` (or `withCredentials: true`).',
  '- **Timestamps:** All timestamps returned by the API are UTC ISO-8601 strings.',
  '- **Strict JSON request bodies:** Request DTOs are strict objects; unexpected fields are rejected with `400 Bad Request`.',
  '- **Errors (`ErrorResponse`):** Validation failures return `400` with `statusCode`, `message`, and structured `errors[]` entries (`code`, `path`, `message`). Other `4xx`/`5xx` HTTP exceptions return `statusCode`, `message`, and `error`.',
].join('\n');

/**
 * Enables Swagger UI outside production unless overridden by SWAGGER_ENABLED.
 */
export function isSwaggerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SWAGGER_ENABLED === 'true') return true;
  if (env.SWAGGER_ENABLED === 'false') return false;
  return env.NODE_ENV !== 'production';
}

/**
 * Builds and cleans the OpenAPI 3.1.0 document shared by live Swagger UI and offline export.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('BuySell Modern API')
    .setDescription(API_DESCRIPTION)
    .setVersion('0.1.0')
    .addServer('/', 'Current server')
    .addServer('http://127.0.0.1:3000', 'Local development')
    .addTag('Health', 'Service and database readiness checks.')
    .addTag('Auth', 'Account registration and authentication endpoints.')
    .setOpenAPIVersion('3.1.0')
    .addCookieAuth(
      'session',
      {
        type:        'apiKey',
        in:          'cookie',
        name:        'session',
        description: 'HttpOnly browser session cookie set after sign-in.',
      },
      'cookieAuth',
    )
    .build();

  const rawDocument = SwaggerModule.createDocument(app, config);
  // Post-process Zod v4 JSON Schemas so refs, literals, and nullability match OpenAPI 3.1.
  return cleanupOpenApiDoc(rawDocument, { version: '3.1' });
}

/**
 * Serializes an OpenAPI document with deterministic formatting and a trailing newline.
 */
export function serializeOpenApiDocument(document: OpenAPIObject): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/**
 * Mounts Swagger UI and the JSON spec endpoint when enabled by environment configuration.
 */
export function mountSwaggerIfEnabled(
  app: INestApplication,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isSwaggerEnabled(env)) return false;

  const document = buildOpenApiDocument(app);
  SwaggerModule.setup(SWAGGER_UI_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_PATH,
    swaggerOptions:  {
      persistAuthorization: true,
      withCredentials:      true,
    },
  });
  return true;
}
