import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  buildOpenApiDocument,
  isSwaggerEnabled,
  mountSwaggerIfEnabled,
  serializeOpenApiDocument,
} from '../src/openapi/openapi.document';
import { PrismaService } from '../src/prisma/prisma.service';

type JsonRecord   = Record<string, unknown>;
type MediaObject  = { schema?: JsonRecord; example?: unknown; examples?: Record<string, JsonRecord> };
type OperationDoc = {
  operationId?: string;
  security?:   unknown;
  tags?:        string[];
  summary?:     string;
  description?: string;
  requestBody?: { required?: boolean; content?: { 'application/json'?: MediaObject } };
  responses:    Record<string, { content?: { 'application/json'?: MediaObject } }>;
};
type OpenApiDoc = {
  openapi:    string;
  info:       { title: string; description: string };
  servers:    Array<{ url: string; description?: string }>;
  tags:       Array<{ name: string; description?: string }>;
  paths:      Record<string, Record<string, OperationDoc>>;
  components: { schemas?: Record<string, JsonRecord>; securitySchemes: Record<string, JsonRecord> };
};

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);
const isNonEmpty   = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

function resolvePointer(root: unknown, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  return ref.slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((cur, key) => (cur && typeof cur === 'object' ? (cur as JsonRecord)[key] : undefined), root);
}

function resolveSchema(doc: OpenApiDoc, node: unknown): JsonRecord | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const rec = node as JsonRecord;
  return typeof rec.$ref === 'string' ? (resolvePointer(doc, rec.$ref) as JsonRecord | undefined) : rec;
}

function getJsonExample(doc: OpenApiDoc, media?: MediaObject): unknown {
  if (!media) return undefined;
  if ('example' in media) return media.example;
  const first = media.examples ? Object.values(media.examples)[0] : undefined;
  if (first && 'value' in first) return first.value;
  const schema = resolveSchema(doc, media.schema);
  return schema && 'example' in schema ? schema.example : undefined;
}

function collectDanglingRefs(doc: OpenApiDoc): string[] {
  const dangling: string[] = [];
  const visit = (node: unknown, path: string): void => {
    if (Array.isArray(node)) return node.forEach((item, i) => visit(item, `${path}[${i}]`));
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as JsonRecord)) {
      if (key === '$ref' && typeof value === 'string' && value.startsWith('#/')) {
        if (resolvePointer(doc, value) === undefined) dangling.push(`${path}.$ref -> ${value}`);
      } else visit(value, `${path}.${key}`);
    }
  };
  visit(doc, '$');
  return dangling;
}

function collectQualityViolations(doc: OpenApiDoc): string[] {
  const violations: string[] = [];
  const seenIds              = new Set<string>();
  for (const [route, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(pathItem ?? {})) {
      if (!HTTP_METHODS.has(method.toLowerCase())) continue;
      const label = `${method.toUpperCase()} ${route}`;
      if (!isNonEmpty(op.operationId)) violations.push(`${label}: missing operationId`);
      else if (seenIds.has(op.operationId!)) violations.push(`${label}: duplicate operationId "${op.operationId}"`);
      else seenIds.add(op.operationId!);
      if (!isNonEmpty(op.summary)) violations.push(`${label}: missing summary`);
      if (!isNonEmpty(op.description)) violations.push(`${label}: missing description`);
      if (!Array.isArray(op.tags) || op.tags.length === 0) violations.push(`${label}: missing tags`);
      const reqMedia = op.requestBody?.content?.['application/json'];
      if (reqMedia && getJsonExample(doc, reqMedia) === undefined) violations.push(`${label}: requestBody application/json missing example`);
      for (const [status, res] of Object.entries(op.responses ?? {})) {
        const resMedia = res?.content?.['application/json'];
        if (resMedia && getJsonExample(doc, resMedia) === undefined) violations.push(`${label} ${status}: response application/json missing example`);
      }
    }
  }
  return violations;
}

async function createOpenApiTestApp(env: NodeJS.ProcessEnv): Promise<{ app: INestApplication; mounted: boolean }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService).useValue({}).compile();
  const app     = moduleRef.createNestApplication();
  const mounted = mountSwaggerIfEnabled(app, env);
  await app.init();
  return { app, mounted };
}

describe('isSwaggerEnabled', () => {
  it('enables Swagger outside production unless explicitly disabled', () => {
    expect(isSwaggerEnabled({})).toBe(true);
    expect(isSwaggerEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(isSwaggerEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(isSwaggerEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })).toBe(true);
    expect(isSwaggerEnabled({ NODE_ENV: 'development', SWAGGER_ENABLED: 'false' })).toBe(false);
  });
});

describe('OpenAPI and Swagger UI', () => {
  let devApp:  INestApplication;
  let prodApp: INestApplication;
  let devDoc:  OpenApiDoc;

  beforeAll(async () => {
    const dev  = await createOpenApiTestApp({ NODE_ENV: 'development' });
    const prod = await createOpenApiTestApp({ NODE_ENV: 'production' });
    expect(dev.mounted).toBe(true);
    expect(prod.mounted).toBe(false);
    devApp  = dev.app;
    prodApp = prod.app;
    devDoc  = (await request(devApp.getHttpServer()).get('/api/docs-json').expect(200)).body as OpenApiDoc;
  });

  afterAll(async () => { await devApp.close(); await prodApp.close(); });

  it('serves Swagger UI and an OpenAPI 3.1.0 document in development', async () => {
    const uiRes = await request(devApp.getHttpServer()).get('/api/docs/');
    expect(uiRes.status).toBe(200);
    expect(uiRes.headers['content-type']).toContain('text/html');
    expect(devDoc.openapi).toBe('3.1.0');
    expect(devDoc.info.title).toBe('BuySell Modern API');
    for (const token of ['cookieAuth', "credentials: 'include'", 'UTC ISO-8601', 'strict', 'ErrorResponse']) {
      expect(devDoc.info.description).toContain(token);
    }
    expect(devDoc.servers[0]).toEqual({ url: '/', description: 'Current server' });
    expect(devDoc.servers.map((server) => server.url)).toContain('http://127.0.0.1:3000');
    expect(devDoc.tags.find((tag) => tag.name === 'Health')?.description).toBeTruthy();
    expect(devDoc.tags.find((tag) => tag.name === 'Auth')?.description).toBeTruthy();
    expect(devDoc.components.securitySchemes.cookieAuth).toMatchObject({ type: 'apiKey', in: 'cookie', name: 'session' });
  });

  it('returns 404 for Swagger UI and JSON in production by default', async () => {
    expect((await request(prodApp.getHttpServer()).get('/api/docs')).status).toBe(404);
    expect((await request(prodApp.getHttpServer()).get('/api/docs-json')).status).toBe(404);
  });

  it('documents GET /health with operation metadata, schemas, and 200/503 examples', () => {
    const op       = devDoc.paths['/health'].get;
    const okMedia  = op.responses['200']?.content?.['application/json'];
    const errMedia = op.responses['503']?.content?.['application/json'];
    expect(op.operationId).toBe('checkHealth');
    expect(op.tags).toContain('Health');
    expect(op.summary).toBeTruthy();
    expect(op.description).toBeTruthy();
    expect(resolveSchema(devDoc, okMedia?.schema)).toBeDefined();
    expect(resolveSchema(devDoc, errMedia?.schema)).toBeDefined();
    expect(getJsonExample(devDoc, okMedia)).toEqual({ status: 'ok', database: 'up' });
    expect(getJsonExample(devDoc, errMedia)).toEqual({ status: 'error', database: 'down' });
  });

  it('documents POST /api/auth/register with strict schema, metadata, and 201/400/409 examples', () => {
    const op        = devDoc.paths['/api/auth/register'].post;
    const reqMedia  = op.requestBody?.content?.['application/json'];
    const reqSchema = resolveSchema(devDoc, reqMedia?.schema);
    expect(op.operationId).toBe('registerWithEmail');
    expect(op.tags).toContain('Auth');
    expect(op.summary).toBeTruthy();
    expect(op.description).toMatch(/normaliz|lowercase/i);
    expect(op.description).toMatch(/whitespace|spaces/i);
    expect(op.description).toMatch(/no.*set-cookie|signed out/i);
    expect(op.requestBody?.required).toBe(true);
    expect(reqSchema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(reqSchema?.required).toEqual(expect.arrayContaining(['email', 'password']));
    expect(getJsonExample(devDoc, reqMedia)).toMatchObject({ email: expect.any(String), password: expect.any(String) });
    for (const status of ['201', '400', '409']) {
      expect(resolveSchema(devDoc, op.responses[status]?.content?.['application/json']?.schema)).toBeDefined();
    }
    expect(getJsonExample(devDoc, op.responses['201']?.content?.['application/json'])).toMatchObject({
      message: expect.any(String),
      user:    expect.objectContaining({ email: expect.any(String), isActive: true, emailVerifiedAt: null }),
    });
    expect(getJsonExample(devDoc, op.responses['400']?.content?.['application/json'])).toMatchObject({
      statusCode: 400,
      message:    expect.any(String),
      errors:     expect.arrayContaining([expect.objectContaining({ code: expect.any(String), message: expect.any(String) })]),
    });
    expect(getJsonExample(devDoc, op.responses['409']?.content?.['application/json'])).toMatchObject({ statusCode: 409, message: expect.any(String) });
  });

  it('documents POST /api/auth/verify-email', () => {
    const op        = devDoc.paths['/api/auth/verify-email'].post;
    const reqMedia  = op.requestBody?.content?.['application/json'];
    const reqSchema = resolveSchema(devDoc, reqMedia?.schema);
    expect(op.operationId).toBe('verifyEmail');
    expect(reqSchema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(reqSchema?.required).toEqual(expect.arrayContaining(['token']));
    expect(getJsonExample(devDoc, reqMedia)).toMatchObject({ token: expect.any(String) });
    expect(resolveSchema(devDoc, op.responses['400']?.content?.['application/json']?.schema)).toBeDefined();
    expect(getJsonExample(devDoc, op.responses['400']?.content?.['application/json'])).toEqual({ statusCode: 400, message: 'Verification link is invalid or has expired.' });
    expect(getJsonExample(devDoc, op.responses['200']?.content?.['application/json'])).toEqual({ message: 'Email confirmed. You can now sign in.', redirectTo: '/sign-in' });
    expect(op.security).toBeUndefined();
  });

  it('rejects non-object JSON arrays on POST /api/auth/register with 400 ErrorResponse', async () => {
    const res = await request(devApp.getHttpServer()).post('/api/auth/register').send([]).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, message: expect.any(String), errors: expect.any(Array) });
  });

  it('matches openapi/openapi.json byte-for-byte with zero dangling refs and full documentation', () => {
    const liveDoc    = buildOpenApiDocument(devApp) as unknown as OpenApiDoc;
    const serialized = serializeOpenApiDocument(liveDoc as unknown as Parameters<typeof serializeOpenApiDocument>[0]);
    expect(readFileSync(resolve(process.cwd(), 'openapi', 'openapi.json'), 'utf8')).toBe(serialized);
    expect(collectDanglingRefs(liveDoc)).toEqual([]);
    expect(collectQualityViolations(liveDoc)).toEqual([]);
  });

  it('flags operations missing description or JSON response example in the quality gate', () => {
    const incompleteDoc: OpenApiDoc = {
      openapi:    '3.1.0',
      info:       { title: 'Test', description: 'Test' },
      servers:    [],
      tags:       [],
      components: { securitySchemes: {} },
      paths:      { '/items': { get: { operationId: 'listItems', tags: ['Items'], summary: 'List items', responses: { '200': { content: { 'application/json': { schema: { type: 'object' } } } } } } } },
    };
    expect(collectQualityViolations(incompleteDoc)).toEqual([
      'GET /items: missing description',
      'GET /items 200: response application/json missing example',
    ]);
  });
});
