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

    const doc = jsonRes.body as {
      openapi:    string;
      info:       { title: string; description: string };
      servers:    Array<{ url: string }>;
      tags:       Array<{ name: string; description?: string }>;
      components: { securitySchemes: Record<string, JsonRecord> };
    };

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
});
