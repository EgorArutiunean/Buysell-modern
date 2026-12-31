# OpenAPI and Swagger guide

BuySell Modern publishes an **OpenAPI 3.1.0** contract generated directly from the NestJS controllers and Zod schemas (`nestjs-zod` v5 + Zod v4 + `@nestjs/swagger` v11). The goal is that developers and AI agents can build and maintain the React frontend using `openapi/openapi.json` and Swagger UI examples without reading backend service code.

## Live Swagger UI and exported spec

| Surface | Path or command | Notes |
| --- | --- | --- |
| Live Swagger UI | `GET /api/docs` | Interactive explorer with pre-filled request/response examples and `withCredentials: true`. |
| Live OpenAPI JSON | `GET /api/docs-json` | Served from the exact same `buildOpenApiDocument(app)` factory as the static file. |
| Static OpenAPI file | `openapi/openapi.json` | Formatted OpenAPI 3.1.0 JSON committed in Git for frontend codegen and PR contract diffs. |
| Export offline | `npm run openapi:generate` | Builds and writes `openapi/openapi.json` without PostgreSQL or `.env`. |
| Drift check | `npm run openapi:check` | Exits non-zero if `openapi/openapi.json` is missing or out of date. |

Swagger UI and `/api/docs-json` are enabled automatically when `NODE_ENV !== 'production'` and disabled by default when `NODE_ENV === 'production'`. Override explicitly with `SWAGGER_ENABLED=true` or `SWAGGER_ENABLED=false` (see `.env.example`).

Both live docs and offline export run through `src/openapi/openapi.document.ts`, which calls `cleanupOpenApiDoc(doc, { version: '3.1' })` so Zod v4 JSON Schemas, `$ref` components, `const` literals, and nullability conform to OpenAPI 3.1.0. Because offline export skips `app.init()`, keep external connections (PostgreSQL, SMTP, Redis) in `onModuleInit()` rather than inside provider constructors, and do not import `devDependencies` (such as `@nestjs/testing`) in `src/`.

## Backend checklist (for developers and AI agents)

When adding or changing an HTTP endpoint or DTO:

1. **Define request and response shapes in Zod v4 (`*.dto.ts`):**
   - Prefer Zod's built-in validators and string formats (for example `z.email()`, `z.url()`, `z.uuid()`, `z.iso.datetime()`, `.min()`, `.max()`) over custom regexes or handwritten validation helpers so constraints stay standard and emit JSON Schema `format`/`pattern` metadata automatically.
   - Use `z.strictObject(...)` on request bodies so unexpected fields are rejected with `400 Bad Request`.
   - Avoid `.transform()` inside request schemas so JSON Schema input/output shapes stay symmetric. Perform post-validation normalization (such as `email.toLowerCase()`) in the service.
   - Add `.describe('...')` to every schema and field to explain business meaning, formats, and edge cases (for example, preserved password whitespace or UTC ISO-8601 timestamps).
   - Add realistic synthetic examples with `.meta({ id: '...', example: ... })` on top-level schemas and `.meta({ example: ... })` on fields. Never use real customer data or generic `"string"` placeholders. Per-field `.meta({ example })` can be skipped on `z.literal(...)` or `z.null()` fields when the parent schema already defines a full object example.
   - `ZodValidationPipe` runs at the HTTP boundary; any future non-HTTP caller (such as an MCP tool or background job) should parse inputs with the same Zod schema before calling a service method directly.
   - Wrap schemas with `createZodDto(Schema)` from `nestjs-zod`.
2. **Annotate the controller thoroughly:**
   - Group routes with `@ApiTags('...')` and add matching tag descriptions in `src/openapi/openapi.document.ts` when introducing a new tag.
   - Add `@ApiOperation({ operationId, summary, description })`:
     - `operationId`: unique, stable verb-noun `camelCase` identifier (for example `checkHealth`, `registerWithEmail`).
     - `summary`: short imperative title.
     - `description`: behavioral rules, side effects, normalization, auth requirements, and cookie behavior that types alone cannot show.
   - Document success responses with `@ZodResponse({ status, description, type: ResponseDto })`.
   - Document every realistic error response (`400`, `401`, `403`, `404`, `409`, `503`) with `@Api*Response({ description, type: ErrorResponseDto })` (or a dedicated status DTO such as `HealthDegradedResponseDto` when an endpoint defines a custom payload). Default `400` validation responses inherit `ErrorResponseDto`'s `errors[]` example automatically; add an inline `example` only when overriding it for other status codes (such as `401`, `403`, `404`, or `409`).
   - For `302 Found` redirect endpoints (such as OAuth start/callback routes) with no JSON body, use `@ApiFoundResponse({ description, headers: { Location: { description, schema: { type: 'string', format: 'uri' }, example } } })`. This satisfies `test/openapi.spec.ts` while still enforcing `operationId`, `summary`, `description`, and `tags`.
   - On authenticated mutating endpoints protected by the CSRF guard (starting in Stage 6), document `@ApiForbiddenResponse({ description, type: ErrorResponseDto, example: { statusCode: 403, message: 'Cross-site request blocked.', error: 'Forbidden' } })`.
3. **Verify and regenerate:**
   - Run `DATABASE_URL="" npm run openapi:generate` to update `openapi/openapi.json`.
   - Run `npm run openapi:check` and `npm test`. The automated quality gate in `test/openapi.spec.ts` fails if:
     - `openapi/openapi.json` differs from the live generated document;
     - any `#/...` `$ref` pointer is dangling;
     - any operation lacks a unique `operationId`, `summary`, `description`, `tags`, or concrete `application/json` examples on its request body or responses.

## Frontend consumption guide (for developers and AI agents)

- **Source of truth:** Read `openapi/openapi.json` offline or browse `/api/docs` when running the backend locally (`http://127.0.0.1:3000`).
- **Typed client generation:** Generate TypeScript types, fetchers, or hooks directly from `openapi/openapi.json` (for example with `openapi-typescript` + `openapi-fetch`, `orval`, or `@hey-api/openapi-ts`).
- **Authentication (`cookieAuth`):** Protected routes use an `HttpOnly` cookie named `session`. Always configure browser fetch/HTTP clients with `credentials: 'include'` (Axios: `withCredentials: true`). Never store session secrets in `localStorage` or JavaScript-readable cookies.
- **CSRF protection (starting in Stage 6):** Authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce origin and `Sec-Fetch-Site` validation against `ALLOWED_ORIGINS` (defaulting to the origin of `APP_BASE_URL`) and return `403 Forbidden` when rejected.
- **Strict requests:** Send only the properties declared in each request schema. Extra keys return `400 Bad Request`.
- **Error handling (`ErrorResponse`):**
  - Zod validation errors (`400`) return `{ statusCode, message, errors: [{ code, path, message }] }`. Use `errors[].path` to attach messages to individual form fields.
  - Other NestJS HTTP exceptions (`401`, `403`, `404`, `409`, etc.) return `{ statusCode, message, error }`.
- **Timestamps:** All timestamps are UTC ISO-8601 strings. Format them to the user's locale in the UI only.

## Official references

- [OpenAPI Specification 3.1.0](https://spec.openapis.org/oas/v3.1.0.html) — Canonical specification (JSON Schema Draft 2020-12 alignment, `operationId`, `examples`, and cookie security schemes).
- [NestJS OpenAPI (Swagger) Guide](https://docs.nestjs.com/openapi/introduction) — Official `@nestjs/swagger` reference (`DocumentBuilder`, decorators, and cookie authentication).
- [nestjs-zod Repository & Docs](https://github.com/BenLorantfy/nestjs-zod) — Official v5 docs for `createZodDto`, `ZodValidationPipe`, `ZodSerializerInterceptor`, `@ZodResponse`, and `cleanupOpenApiDoc`.
- [Zod v4 JSON Schema](https://zod.dev/json-schema) and [Zod v4 Metadata](https://zod.dev/metadata) — Official docs for `.describe()` and `.meta({ id, example })` output.
- Optional future linter: [Redocly CLI](https://redocly.com/docs/cli/) for ruleset-based OpenAPI 3.1 linting if the API grows beyond the Jest quality gate.
