import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAuthRequestPath } from '../../auth/auth.paths';

export const MAX_JSON_BODY_BYTES = 1_048_576;

type NextFunction = (error?: unknown) => void;
type MiddlewareRequest = IncomingMessage & { body?: unknown };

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
        res.setHeader('connection', 'close');
        sendRawJsonError(res, 413, 'Payload Too Large', 'JSON request body exceeds 1 MB limit');
        req.pause();
        res.on('finish', () => req.destroy());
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
