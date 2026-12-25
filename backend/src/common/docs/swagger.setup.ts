import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { API_PREFIX, SWAGGER_DOCS_PATH } from '../http/api.constants';

/** Build the shared CropBridge OpenAPI document from a configured Nest app. */
export function createSwaggerDocument(app: INestApplication): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('CropBridge API')
    .setDescription(
      'Two-tier perishable agricultural marketplace and traditional food awareness API for Akwa Ibom State, Nigeria. All responses are raw JSON; all monetary values are in NGN.',
    )
    .setVersion('0.1.0')
    .addCookieAuth(
      'better-auth.session_token',
      {
        type: 'apiKey',
        in: 'cookie',
        description: 'Better Auth session cookie issued by POST /api/v1/auth/sign-in/email',
      },
      'better-auth.session_token',
    )
    .build();

  return SwaggerModule.createDocument(app, swaggerConfig);
}

/** Register Swagger UI and JSON docs under the global API prefix. */
export function setupSwagger(app: INestApplication): void {
  const document = createSwaggerDocument(app);
  SwaggerModule.setup(SWAGGER_DOCS_PATH, app, document);
}

export { API_PREFIX, SWAGGER_DOCS_PATH };
