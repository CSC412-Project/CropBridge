import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { closeDatabase, getPool } from './db';
import { checkSmokeDependencies } from './smoke-deps';
import 'dotenv/config';

const DEFAULT_PORT = 3000;

export function resolvePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_PORT;
  }

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${raw}": expected an integer between 1 and 65535`);
  }
  return port;
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const smoke = checkSmokeDependencies();
  if (!smoke.zod || !smoke.pg) {
    throw new Error('Smoke dependency check failed: Zod and pg must be available');
  }

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  try {
    await getPool().query('SELECT 1');
    logger.log('Database connection established');
  } catch (error) {
    logger.error('Database connection failed; server will not start');
    await closeDatabase();
    await app.close();
    throw error;
  }

  configureApp(app);

  const port = resolvePort(process.env.PORT);
  await app.listen(port);
  logger.log(`CropBridge API listening on http://localhost:${port}/api/v1`);
  logger.log(`Swagger docs available at http://localhost:${port}/api/v1/docs`);
}

if (import.meta.main) {
  void bootstrap();
}
