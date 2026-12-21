import type { IncomingMessage, ServerResponse } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { BETTER_AUTH_BASE_PATH } from './auth/auth.config';
import { AuthService } from './auth/auth.service';
import { buildErrorBody } from './common/errors/raw-json-exception.filter';

export const API_PREFIX = 'api/v1';
export const SWAGGER_DOCS_PATH = `${API_PREFIX}/docs`;
export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';
export const MAX_JSON_BODY_BYTES = 1_048_576;

type NextFunction = (error?: unknown) => void;
type MiddlewareRequest = IncomingMessage & { body?: unknown };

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

/** True when the request URL targets the Better Auth mount (`/api/v1/auth/*`). */
export function isAuthRequestPath(url: string | undefined): boolean {
  const pathname = (url ?? '').split('?')[0];
  return pathname === BETTER_AUTH_BASE_PATH || pathname.startsWith(`${BETTER_AUTH_BASE_PATH}/`);
}

/** True for JSON media types (`application/json`, `application/*+json`). */
export function isJsonContentType(header: string | undefined): boolean {
  if (!header) {
    return false;
  }
  const mediaType = header.split(';')[0].trim().toLowerCase();
  return /^application\/(?:[\w.+-]+\+)?json$/.test(mediaType);
}

function sendRawJsonError(
  res: ServerResponse,
  statusCode: number,
  error: string,
  message: string,
): void {
  res.statusCode = statusCode;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ statusCode, error, message }));
}

/**
 * JSON body parser for the app when Nest's built-in body parser is disabled.
 * It deliberately skips `/api/v1/auth/*` so Better Auth can read the raw body
 * stream, while every other JSON route receives `req.body` as usual.
 */
export function createJsonBodyParserMiddleware() {
  return (req: MiddlewareRequest, res: ServerResponse, next: NextFunction): void => {
    if (isAuthRequestPath(req.url) || req.body !== undefined) {
      next();
      return;
    }

    if (!isJsonContentType(req.headers['content-type'])) {
      next();
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const finish = (): void => {
      settled = true;
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) {
        return;
      }
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += buffer.length;
      if (size > MAX_JSON_BODY_BYTES) {
        finish();
        sendRawJsonError(res, 413, 'Payload Too Large', 'JSON request body exceeds 1 MB limit');
        return;
      }
      chunks.push(buffer);
    });

    req.on('error', () => {
      if (settled) {
        return;
      }
      finish();
      sendRawJsonError(res, 400, 'Bad Request', 'Failed to read request body');
    });

    req.on('end', () => {
      if (settled) {
        return;
      }
      finish();
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw.length === 0) {
        req.body = {};
        next();
        return;
      }
      try {
        req.body = JSON.parse(raw);
      } catch {
        sendRawJsonError(res, 400, 'Bad Request', 'Invalid JSON request body');
        return;
      }
      next();
    });
  };
}

/**
 * Hand raw `/api/v1/auth/*` requests to Better Auth's Node handler. The route
 * bypasses Nest's JSON parser so email/password sign-up/sign-in work intact.
 */
export function createAuthMiddleware(authService: AuthService) {
  return (req: IncomingMessage, res: ServerResponse, next: NextFunction): void => {
    if (!isAuthRequestPath(req.url)) {
      next();
      return;
    }

    void authService.handleNodeRequest(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const { statusCode, body } = buildErrorBody(error);
      res.statusCode = statusCode;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(body));
    });
  };
}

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

/** Configure global prefix, body parsing, Better Auth, CORS and Swagger docs. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.use(createJsonBodyParserMiddleware());
  app.use(createAuthMiddleware(app.get(AuthService)));
  app.enableCors({
    origin: resolveCorsOrigin(process.env.FRONTEND_URL),
    credentials: true,
  });

  const document = createSwaggerDocument(app);
  SwaggerModule.setup(SWAGGER_DOCS_PATH, app, document);
}
