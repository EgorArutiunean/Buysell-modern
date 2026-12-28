import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { buildOpenApiDocument, serializeOpenApiDocument } from './openapi.document';

const OUTPUT_PATH = resolve(process.cwd(), 'openapi', 'openapi.json');

/**
 * Generates or verifies openapi/openapi.json offline without connecting to PostgreSQL.
 */
async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  // Stub PrismaService and skip app.init() so spec export works without .env or a database.
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

  const app = moduleRef.createNestApplication();
  try {
    const document   = buildOpenApiDocument(app);
    const serialized = serializeOpenApiDocument(document);

    if (checkOnly) {
      if (!existsSync(OUTPUT_PATH)) {
        console.error(`Missing ${OUTPUT_PATH}. Run "npm run openapi:generate" to create it.`);
        process.exitCode = 1;
        return;
      }
      const existing = readFileSync(OUTPUT_PATH, 'utf8');
      if (existing !== serialized) {
        console.error(`${OUTPUT_PATH} is out of date. Run "npm run openapi:generate" to refresh it.`);
        process.exitCode = 1;
        return;
      }
      console.log(`OpenAPI spec is up to date: ${OUTPUT_PATH}`);
      return;
    }

    mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
    writeFileSync(OUTPUT_PATH, serialized, 'utf8');
    console.log(`Wrote OpenAPI spec: ${OUTPUT_PATH}`);
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
