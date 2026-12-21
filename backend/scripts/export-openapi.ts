import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { API_PREFIX, createSwaggerDocument } from '../src/app.setup';

/**
 * Export the live Nest/Swagger OpenAPI contract to `backend/openapi.json`
 * without binding a port or requiring a database connection.
 */
async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: false });
  try {
    app.setGlobalPrefix(API_PREFIX);
    const document = createSwaggerDocument(app);
    const outputPath = resolve(import.meta.dir, '..', 'openapi.json');
    writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    console.log(`Exported OpenAPI contract to ${outputPath}`);
  } finally {
    await app.close();
  }
}

await main();
