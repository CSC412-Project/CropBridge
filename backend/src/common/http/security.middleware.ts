import type { IncomingMessage, ServerResponse } from 'node:http';

type NextFunction = (error?: unknown) => void;
type SecurityRequest = IncomingMessage & {
  ip?: string;
  originalUrl?: string;
};

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

interface RateLimitRule {
  key: 'auth' | 'media-upload' | 'public-listing';
  limit: number;
  matches: (method: string, pathname: string) => boolean;
}

const WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 10_000;
const RATE_LIMIT_RULES: readonly RateLimitRule[] = [
  {
    key: 'auth',
    limit: 60,
    matches: (_method, pathname) =>
      pathname === '/api/v1/auth' || pathname.startsWith('/api/v1/auth/'),
  },
  {
    key: 'media-upload',
    limit: 10,
    matches: (method, pathname) =>
      method === 'POST' && pathname === '/api/v1/media/upload',
  },
  {
    key: 'public-listing',
    limit: 120,
    matches: (method, pathname) =>
      method === 'GET' &&
      [
        '/api/v1/search',
        '/api/v1/products',
        '/api/v1/batches/retail',
        '/api/v1/distributors/verified',
        '/api/v1/farmers',
      ].includes(pathname),
  },
];

export function createSecurityHeadersMiddleware() {
  return (req: SecurityRequest, res: ServerResponse, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const forwardedProto = req.headers['x-forwarded-proto'];
    const isHttps =
      ('encrypted' in req.socket && req.socket.encrypted === true) ||
      (typeof forwardedProto === 'string' && forwardedProto.split(',')[0]?.trim() === 'https');
    if (process.env.NODE_ENV === 'production' && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    next();
  };
}

export function createRateLimitMiddleware(options: {
  windowMs?: number;
  rules?: readonly RateLimitRule[];
} = {}) {
  const windowMs = options.windowMs ?? WINDOW_MS;
  const rules = options.rules ?? RATE_LIMIT_RULES;
  const buckets = new Map<string, RateLimitBucket>();

  return (req: SecurityRequest, res: ServerResponse, next: NextFunction): void => {
    const pathname = new URL(req.originalUrl ?? req.url ?? '/', 'http://localhost').pathname;
    const rule = rules.find((candidate) =>
      candidate.matches(req.method ?? 'GET', pathname),
    );
    if (!rule) {
      next();
      return;
    }

    const now = Date.now();
    const clientId = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const bucketKey = `${clientId}:${rule.key}`;
    let bucket = buckets.get(bucketKey);
    if (bucket?.resetAt !== undefined && bucket.resetAt <= now) {
      buckets.delete(bucketKey);
      bucket = undefined;
    }
    if (!bucket) {
      if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey);
        }
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(bucketKey, bucket);
    }

    bucket.count += 1;
    if (bucket.count <= rule.limit) {
      next();
      return;
    }

    res.statusCode = 429;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('retry-after', String(Math.ceil((bucket.resetAt - now) / 1000)));
    res.end(
      JSON.stringify({
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'Too many requests; try again later',
      }),
    );
  };
}
