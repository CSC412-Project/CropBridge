import type { INestApplication } from '@nestjs/common';
import { createAuthMiddleware } from './auth/auth.middleware';
import { isAuthRequestPath } from './auth/auth.paths';
import { AuthService } from './auth/auth.service';
import { API_PREFIX, SWAGGER_DOCS_PATH } from './common/http/api.constants';
import { DEFAULT_FRONTEND_URL, resolveCorsOrigin } from './common/http/cors.config';
import {
  createJsonBodyParserMiddleware,
  isJsonContentType,
  MAX_JSON_BODY_BYTES,
} from './common/http/json-body.middleware';
import { createSwaggerDocument, setupSwagger } from './common/docs/swagger.setup';
import {
  createRateLimitMiddleware,
  createSecurityHeadersMiddleware,
} from './common/http/security.middleware';

// Re-export infrastructure helpers so existing imports from `app.setup` keep working.
export {
  API_PREFIX,
  createAuthMiddleware,
  createJsonBodyParserMiddleware,
  createSwaggerDocument,
  DEFAULT_FRONTEND_URL,
  isAuthRequestPath,
  isJsonContentType,
  MAX_JSON_BODY_BYTES,
  resolveCorsOrigin,
  SWAGGER_DOCS_PATH,
};

/** Configure global prefix, body parsing, Better Auth, CORS and Swagger docs. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.use(createSecurityHeadersMiddleware());
  // This limiter is per-process; use a shared store such as Redis across instances.
  // Behind a reverse proxy, configure Express trust proxy only for trusted proxy hops.
  app.use(createRateLimitMiddleware());
  app.use(createJsonBodyParserMiddleware());
  app.use(createAuthMiddleware(app.get(AuthService)));
  app.enableCors({
    origin: resolveCorsOrigin(process.env.FRONTEND_URL),
    credentials: true,
  });

  if (process.env.NODE_ENV !== 'production') {
    setupSwagger(app);
  }
}
