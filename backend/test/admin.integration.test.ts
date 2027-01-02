import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { NestFactory } from '@nestjs/core';
import { AdminController } from '../src/admin/admin.controller';
import { AdminService } from '../src/admin/admin.service';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { configureApp } from '../src/app.setup';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';

const adminUser: PublicUser = {
  id: 'real-admin-id',
  name: 'Admin User',
  email: 'admin@cropbridge.test',
  emailVerified: true,
  image: null,
  role: 'ADMIN',
  lga: 'Uyo',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

let receivedQuery:
  | {
      filters: Record<string, unknown>;
      page: number;
      limit: number;
    }
  | undefined;
const receivedAdminActors: Array<{ actorId: string; actorRole: string }> = [];

const fakeAuthService = {
  async getSession() {
    return {
      user: adminUser,
      session: {
        id: 'admin-session',
        userId: adminUser.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in admin integration test');
  },
};

const fakeAdminService = {
  async verifyFarmer(
    _userId: string,
    _status: string,
    _notes: string,
    actorId: string,
    actorRole: string,
  ) {
    receivedAdminActors.push({ actorId, actorRole });
    return { id: _userId };
  },
  async verifyDistributor(
    _userId: string,
    _status: string,
    _notes: string,
    actorId: string,
    actorRole: string,
  ) {
    receivedAdminActors.push({ actorId, actorRole });
    return { id: _userId };
  },
  async suspendUser(_userId: string, _body: unknown, actorId: string, actorRole: string) {
    receivedAdminActors.push({ actorId, actorRole });
    return { id: _userId };
  },
  async flagBatch(_batchId: string, _body: unknown, actorId: string, actorRole: string) {
    receivedAdminActors.push({ actorId, actorRole });
    return { id: _batchId };
  },
  async getAuditLogs(filters: Record<string, unknown>, page: number, limit: number) {
    receivedQuery = { filters, page, limit };
    return { total: 0, rows: [] };
  },
};

@Module({
  controllers: [AdminController],
  providers: [
    { provide: AdminService, useValue: fakeAdminService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class AdminTestModule {}

describe('Admin audit-log query validation', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(AdminTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('validates, caps and forwards audit-log filters and pagination', async () => {
    receivedQuery = undefined;
    const response = await fetch(
      `${baseUrl}/api/v1/admin/audit-logs?actorId=real-admin-id&entityType=order&from=2026-01-01T00%3A00%3A00.000Z&page=2&limit=100`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ total: 0, rows: [] });
    expect(receivedQuery).toEqual({
      filters: {
        actorId: 'real-admin-id',
        entityType: 'order',
        from: new Date('2026-01-01T00:00:00.000Z'),
      },
      page: 2,
      limit: 100,
    });
  });

  test('rejects invalid pages and limits outside 1..100', async () => {
    for (const query of ['page=0&limit=10', 'page=1&limit=0', 'page=1&limit=101']) {
      const response = await fetch(`${baseUrl}/api/v1/admin/audit-logs?${query}`);
      expect(response.status).toBe(400);
    }
  });

  test('passes the authenticated administrator identity into every admin mutation', async () => {
    receivedAdminActors.length = 0;
    const requests = [
      ['/api/v1/admin/farmers/farmer-id/verify', { status: 'VERIFIED' }],
      ['/api/v1/admin/distributors/distributor-id/verify', { status: 'REJECTED' }],
      ['/api/v1/admin/users/user-id/suspend', { suspended: true }],
      ['/api/v1/admin/batches/batch-id/flag', { flagged: true }],
    ];
    for (const [path, body] of requests) {
      const response = await fetch(`${baseUrl}${path}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(200);
    }
    expect(receivedAdminActors).toEqual(
      Array.from({ length: 4 }, () => ({ actorId: 'real-admin-id', actorRole: 'ADMIN' })),
    );
  });
});
