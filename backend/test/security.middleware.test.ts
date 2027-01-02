import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createServer, type Server } from 'node:http';
import {
  createRateLimitMiddleware,
  createSecurityHeadersMiddleware,
} from '../src/common/http/security.middleware';

describe('security HTTP middleware', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const securityHeaders = createSecurityHeadersMiddleware();
    const rateLimit = createRateLimitMiddleware({
      windowMs: 60_000,
      rules: [{ key: 'auth', limit: 1, matches: () => true }],
    });
    server = createServer((req, res) => {
      securityHeaders(req, res, () => {
        rateLimit(req, res, () => res.end('ok'));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not start');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  test('sets baseline headers and sends a raw JSON 429 after the configured threshold', async () => {
    const first = await fetch(`${baseUrl}/limited`);
    expect(first.status).toBe(200);
    expect(first.headers.get('x-content-type-options')).toBe('nosniff');
    expect(first.headers.get('x-frame-options')).toBe('DENY');
    expect(first.headers.get('referrer-policy')).toBe('no-referrer');

    const second = await fetch(`${baseUrl}/limited`);
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBeDefined();
    expect(await second.json()).toEqual({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many requests; try again later',
    });
  });

  test('sets HSTS only in production on HTTPS requests', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const response = await fetch(`${baseUrl}/secure`, {
        headers: { 'x-forwarded-proto': 'https' },
      });
      expect(response.headers.get('strict-transport-security')).toBe(
        'max-age=31536000; includeSubDomains',
      );
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  test('applies the configured auth-route threshold across endpoints for the same client', async () => {
    const limiter = createRateLimitMiddleware();
    const authServer = createServer((req, res) => {
      limiter(req, res, () => res.end('ok'));
    });
    await new Promise<void>((resolve) => authServer.listen(0, '127.0.0.1', resolve));
    const address = authServer.address();
    if (!address || typeof address === 'string') throw new Error('Auth test server did not start');
    const authUrl = `http://127.0.0.1:${address.port}/api/v1/auth`;

    try {
      for (let count = 0; count < 60; count += 1) {
        const response = await fetch(`${authUrl}/endpoint-${count}`);
        expect(response.status).toBe(200);
      }
      const limited = await fetch(`${authUrl}/another-endpoint`);
      expect(limited.status).toBe(429);
    } finally {
      await new Promise<void>((resolve, reject) =>
        authServer.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  test('evicts the oldest rate-limit bucket once the in-memory bucket cap is reached', () => {
    const limiter = createRateLimitMiddleware({
      rules: [{ key: 'auth', limit: 1, matches: () => true }],
    });
    type Request = Parameters<typeof limiter>[0];
    type Response = Parameters<typeof limiter>[1];
    const send = (ip: string): boolean => {
      const req = {
        url: '/limited',
        method: 'GET',
        ip,
        headers: {},
        socket: { remoteAddress: '127.0.0.1' },
      } as Request;
      const res = {
        statusCode: 200,
        setHeader() {},
        end() {},
      } as unknown as Response;
      let proceeded = false;
      limiter(req, res, () => {
        proceeded = true;
      });
      return proceeded;
    };

    for (let index = 0; index < 10_001; index += 1) {
      expect(send(`client-${index}`)).toBe(true);
    }

    expect(send('client-0')).toBe(true);
  });
});
