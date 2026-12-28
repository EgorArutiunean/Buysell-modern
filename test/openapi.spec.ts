import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  isSwaggerEnabled,
  mountSwaggerIfEnabled,
} from '../src/openapi/openapi.document';
import { PrismaService } from '../src/prisma/prisma.service';

type JsonRecord = Record<string, unknown>;

type OpenApiDoc = {
  openapi:    string;
  info:       { title: string; description: string };
  servers:    Array<{ url: string }>;
  tags:       Array<{ name: string; description?: string }>;
  paths:      Record<string, Record<string, JsonRecord>>;
  components: {
    schemas?:        Record<string, JsonRecord>;
    securitySchemes: Record<string, JsonRecord>;
  };
};

function resolveJsonPointer(root: unknown, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce<unknown>((current, key) => {
      if (typeof current !== 'object' || current === null) return undefined;
      return (current as JsonRecord)[key];
    }, root);
}

function resolveSchema(doc: OpenApiDoc, node: unknown): JsonRecord | undefined {
  if (typeof node !== 'object' || node === null) return undefined;
  const record = node as JsonRecord;
  if (typeof record.$ref === 'string') {
    return resolveJsonPointer(doc, record.$ref) as JsonRecord | undefined;
  }
  return record;
}

function getJsonExample(doc: OpenApiDoc, media: unknown): unknown {
  if (typeof media !== 'object' || media === null) return undefined;
  const record = media as JsonRecord;
  if ('example' in record) return record.example;
  if (typeof record.examples === 'object' && record.examples !== null) {
    const first = Object.values(record.examples as Record<string, JsonRecord>)[0];
    if (first && 'value' in first) return first.value;
  }
  const schema = resolveSchema(doc, record.schema);
  if (schema && 'example' in schema) return schema.example;
  return undefined;
}

async function createOpenApiTestApp(env: NodeJS.ProcessEnv): Promise<{
  app:     INestApplication;
  mounted: boolean;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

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

  beforeAll(async () => {
    const dev  = await createOpenApiTestApp({ NODE_ENV: 'development' });
    const prod = await createOpenApiTestApp({ NODE_ENV: 'production' });
    expect(dev.mounted).toBe(true);
    expect(prod.mounted).toBe(false);
    devApp  = dev.app;
    prodApp = prod.app;
  });

  afterAll(async () => {
    await devApp.close();
    await prodApp.close();
  });

  it('serves Swagger UI and an OpenAPI 3.1.0 document in development', async () => {
    const uiRes = await request(devApp.getHttpServer()).get('/api/docs/');
    expect(uiRes.status).toBe(200);
    expect(uiRes.headers['content-type']).toContain('text/html');

    const jsonRes = await request(devApp.getHttpServer()).get('/api/docs-json');
    expect(jsonRes.status).toBe(200);

    const doc = jsonRes.body as OpenApiDoc;

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title).toBe('BuySell Modern API');
    expect(doc.info.description).toContain('cookieAuth');
    expect(doc.info.description).toContain("credentials: 'include'");
    expect(doc.info.description).toContain('UTC ISO-8601');
    expect(doc.info.description).toContain('strict');
    expect(doc.info.description).toContain('ErrorResponse');

    expect(doc.servers.map((server) => server.url)).toContain('http://127.0.0.1:3000');

    const healthTag = doc.tags.find((tag) => tag.name === 'Health');
    const authTag   = doc.tags.find((tag) => tag.name === 'Auth');
    expect(healthTag?.description).toBeTruthy();
    expect(authTag?.description).toBeTruthy();

    expect(doc.components.securitySchemes.cookieAuth).toMatchObject({
      type: 'apiKey',
      in:   'cookie',
      name: 'session',
    });
  });

  it('returns 404 for Swagger UI and JSON in production by default', async () => {
    const uiRes   = await request(prodApp.getHttpServer()).get('/api/docs');
    const jsonRes = await request(prodApp.getHttpServer()).get('/api/docs-json');
    expect(uiRes.status).toBe(404);
    expect(jsonRes.status).toBe(404);
  });

  it('documents GET /health with operation metadata, schemas, and 200/503 examples', async () => {
    const jsonRes = await request(devApp.getHttpServer()).get('/api/docs-json').expect(200);
    const doc     = jsonRes.body as OpenApiDoc;
    const op      = doc.paths['/health']?.get as {
      operationId?: string;
      tags?:        string[];
      summary?:     string;
      description?: string;
      responses:    Record<string, { content?: { 'application/json'?: JsonRecord } }>;
    };

    expect(op.operationId).toBe('checkHealth');
    expect(op.tags).toContain('Health');
    expect(op.summary).toBeTruthy();
    expect(op.description).toBeTruthy();

    const okMedia  = op.responses['200']?.content?.['application/json'];
    const errMedia = op.responses['503']?.content?.['application/json'];
    expect(resolveSchema(doc, okMedia?.schema)).toBeDefined();
    expect(resolveSchema(doc, errMedia?.schema)).toBeDefined();
    expect(getJsonExample(doc, okMedia)).toEqual({ status: 'ok', database: 'up' });
    expect(getJsonExample(doc, errMedia)).toEqual({ status: 'error', database: 'down' });
  });
});
