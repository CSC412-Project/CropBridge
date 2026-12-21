import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const API_PREFIX = 'api/v1';
export const SWAGGER_DOCS_PATH = `${API_PREFIX}/docs`;
export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';

/**
 * Resolve allowed CORS origin(s) from FRONTEND_URL. Supports a single origin
 * or a comma-separated list; defaults to the local React dev server.
 */
export function resolveCorsOrigin(raw: string | undefined): string | string[] {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return DEFAULT_FRONTEND_URL;
  }

  const origins = trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (origins.length === 0) {
    return DEFAULT_FRONTEND_URL;
  }

  return origins.length === 1 ? origins[0] : origins;
}

/** Configure global prefix, CORS (with credentials) and Swagger docs. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableCors({
    origin: resolveCorsOrigin(process.env.FRONTEND_URL),
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('CropBridge API')
    .setDescription(
      'Two-tier perishable agricultural marketplace and traditional food awareness API for Akwa Ibom State, Nigeria. All responses are raw JSON; all monetary values are in NGN.',
    )
    .setVersion('0.1.0')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(SWAGGER_DOCS_PATH, app, document);
}
