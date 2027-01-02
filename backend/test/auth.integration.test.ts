import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { IncomingHttpHeaders } from 'node:http';
import {
  Body,
  Controller,
  Get,
  Module,
  Post,
  UseGuards,
  type INestApplication,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { CurrentUser } from '../src/auth/decorators/current-user.decorator';
import { Roles } from '../src/auth/decorators/roles.decorator';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { MAX_JSON_BODY_BYTES } from '../src/common/http/json-body.middleware';
import { closeDatabase } from '../src/db';

function testUser(role: PublicUser['role']): PublicUser {
  return {
    id: `user-${role.toLowerCase()}`,
    name: `${role} User`,
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const fakeAuthService = {
  async getSession(headers: IncomingHttpHeaders) {
    const rawRole = headers['x-test-role'];
    const role = Array.isArray(rawRole) ? rawRole[0] : rawRole;
    if (role !== 'FARMER' && role !== 'DISTRIBUTOR' && role !== 'CUSTOMER') {
      return null;
    }
    const user = testUser(role);
    return {
      user,
      session: {
        id: `session-${user.id}`,
        userId: user.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in fake auth test');
  },
};

@Controller('role-test')
@UseGuards(AuthGuard, RolesGuard)
class RoleProtectedController {
  @Get('farmer')
  @Roles('FARMER')
  farmerOnly(@CurrentUser() user: PublicUser): PublicUser {
    return user;
  }

  @Get('any')
  @Roles('FARMER', 'CUSTOMER')
  anyRole(@CurrentUser('id') userId: string): { userId: string } {
    return { userId };
  }
}

@Controller('echo')
class EchoController {
  @Post()
  echo(@Body() body: unknown): { body: unknown } {
    return { body };
  }
}

@Module({
  controllers: [RoleProtectedController, EchoController],
  providers: [
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class GuardTestModule {}

describe('Guards, @CurrentUser, role enforcement & JSON body parsing', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(GuardTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('unauthenticated role-protected route returns raw JSON 401', async () => {
    const response = await fetch(`${baseUrl}/api/v1/role-test/farmer`);
    expect(response.status).toBe(401);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(401);
    expect(body.error).toBe('Unauthorized');
    expect(body.message).toBe('Authentication required');
    expect(body.data).toBeUndefined();
  });

  test('authenticated user with the wrong role receives raw JSON 403', async () => {
    const response = await fetch(`${baseUrl}/api/v1/role-test/farmer`, {
      headers: { 'x-test-role': 'CUSTOMER' },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(403);
    expect(body.error).toBe('Forbidden');
    expect(String(body.message)).toContain('FARMER');
  });

  test('authenticated user with an allowed role receives raw JSON user data', async () => {
    const response = await fetch(`${baseUrl}/api/v1/role-test/farmer`, {
      headers: { 'x-test-role': 'FARMER' },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as PublicUser & Record<string, unknown>;
    expect(body.id).toBe('user-farmer');
    expect(body.role).toBe('FARMER');
    expect(body.lga).toBe('Uyo');
    expect(body.data).toBeUndefined();
  });

  test('@CurrentUser supports selecting a single field', async () => {
    const response = await fetch(`${baseUrl}/api/v1/role-test/any`, {
      headers: { 'x-test-role': 'CUSTOMER' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: 'user-customer' });
  });

  test('non-auth routes still receive parsed JSON bodies with bodyParser disabled', async () => {
    const response = await fetch(`${baseUrl}/api/v1/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Afang', quantity: 3 }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ body: { name: 'Afang', quantity: 3 } });
  });

  test('malformed JSON on non-auth routes returns raw JSON 400', async () => {
    const response = await fetch(`${baseUrl}/api/v1/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(body.message).toBe('Invalid JSON request body');
  });

  test('oversized JSON requests return 413 and close the connection', async () => {
    const response = await fetch(`${baseUrl}/api/v1/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: 'x'.repeat(MAX_JSON_BODY_BYTES) }),
    });
    expect(response.status).toBe(413);
    expect(response.headers.get('connection')).toBe('close');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await response.json()).statusCode).toBe(413);
  });

  test('does not expose Swagger when NODE_ENV is production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const productionApp = await NestFactory.create(GuardTestModule, {
      bodyParser: false,
      logger: false,
    });
    try {
      configureApp(productionApp);
      await productionApp.listen(0, '127.0.0.1');
      const response = await fetch(`${await productionApp.getUrl()}/api/v1/docs-json`);
      expect(response.status).toBe(404);
    } finally {
      await productionApp.close();
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });
});

describe('Better Auth route mount & /api/v1/users/me', () => {
  let app: INestApplication;
  let baseUrl: string;
  const previousEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:1/cropbridge';
    process.env.BETTER_AUTH_SECRET = 'test-secret-that-is-at-least-32-characters-long';
    process.env.BETTER_AUTH_URL = 'http://localhost:3000';

    app = await NestFactory.create(AppModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
    await closeDatabase();
    for (const key of ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'] as const) {
      if (previousEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previousEnv[key];
      }
    }
  });

  test('GET /api/v1/auth/get-session is served by Better Auth as raw JSON null', async () => {
    const response = await fetch(`${baseUrl}/api/v1/auth/get-session`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toBeNull();
  });

  test('GET /api/v1/users/me requires auth and returns raw JSON 401', async () => {
    const response = await fetch(`${baseUrl}/api/v1/users/me`);
    expect(response.status).toBe(401);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  test('PATCH /api/v1/users/me requires auth before validation', async () => {
    const response = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lga: 'Uyo' }),
    });
    expect(response.status).toBe(401);
  });

  test('Swagger includes users/me metadata', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as { paths: Record<string, unknown> };
    expect(document.paths['/api/v1/users/me']).toBeDefined();
  });
});
