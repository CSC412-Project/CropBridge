import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { configureApp, DEFAULT_FRONTEND_URL, resolveCorsOrigin } from '../src/app.setup';

describe('resolveCorsOrigin', () => {
  test('defaults to local React dev server', () => {
    expect(resolveCorsOrigin(undefined)).toBe(DEFAULT_FRONTEND_URL);
    expect(resolveCorsOrigin('')).toBe(DEFAULT_FRONTEND_URL);
    expect(resolveCorsOrigin('   ')).toBe(DEFAULT_FRONTEND_URL);
    expect(resolveCorsOrigin(',')).toBe(DEFAULT_FRONTEND_URL);
  });

  test('supports single and comma-separated origins', () => {
    expect(resolveCorsOrigin('https://cropbridge.example')).toBe('https://cropbridge.example');
    expect(resolveCorsOrigin('https://a.example, https://b.example')).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });
});

describe('App infrastructure', () => {
  let app: INestApplication;
  let baseUrl: string;
  const previousFrontendUrl = process.env.FRONTEND_URL;
  const testOrigin = 'http://frontend.test';

  beforeAll(async () => {
    process.env.FRONTEND_URL = testOrigin;
    app = await NestFactory.create(AppModule, { logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    if (previousFrontendUrl === undefined) {
      delete process.env.FRONTEND_URL;
    } else {
      process.env.FRONTEND_URL = previousFrontendUrl;
    }
  });

  test('GET /api/v1/meta/lgas returns currency and the 31 Akwa Ibom LGAs as raw JSON', async () => {
    const response = await fetch(`${baseUrl}/api/v1/meta/lgas`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = (await response.json()) as { currency: string; lgas: string[] };
    expect(Object.keys(body).sort()).toEqual(['currency', 'lgas']);
    expect(body.currency).toBe('NGN');
    expect(body.lgas).toHaveLength(31);
    expect(body.lgas).toContain('Uyo');
    expect(body.lgas).toContain('Urue-Offong/Oruko');
  });

  test('GET /api/v1/health remains reachable under the global prefix', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('cropbridge-api');
  });

  test('Swagger docs are served at /api/v1/docs with route metadata', async () => {
    const docsResponse = await fetch(`${baseUrl}/api/v1/docs`);
    expect(docsResponse.status).toBe(200);

    const jsonResponse = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(jsonResponse.status).toBe(200);
    const document = (await jsonResponse.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(typeof document.openapi).toBe('string');
    expect(document.paths['/api/v1/meta/lgas']).toBeDefined();
    expect(document.paths['/api/v1/health']).toBeDefined();
  });

  test('CORS allows the configured frontend origin with credentials', async () => {
    const response = await fetch(`${baseUrl}/api/v1/meta/lgas`, {
      method: 'OPTIONS',
      headers: {
        Origin: testOrigin,
        'Access-Control-Request-Method': 'GET',
      },
    });
    expect(response.headers.get('access-control-allow-origin')).toBe(testOrigin);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  test('unknown routes return raw JSON 404 errors through the global filter', async () => {
    const response = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(404);
    expect(body.error).toBe('Not Found');
    expect(typeof body.message).toBe('string');
    expect(body.success).toBeUndefined();
    expect(body.data).toBeUndefined();
  });
});
