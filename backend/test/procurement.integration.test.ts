import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import { ProcurementController } from '../src/procurement/procurement.controller';
import type { CreateProcurementMatchInput } from '../src/procurement/procurement.schemas';
import { ProcurementService } from '../src/procurement/procurement.service';
import type { ProcurementMatchResponse } from '../src/procurement/procurement.util';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';

function makeUser(role: PublicUser['role'], lga = 'Eket'): PublicUser {
  return {
    id: `user-${role.toLowerCase()}`,
    name: 'Idongesit Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const MATCH_RESPONSE: ProcurementMatchResponse = {
  requestedQuantity: 10,
  allocatedQuantity: 10,
  shortfallQuantity: 0,
  isFullyMatched: true,
  estimatedTotalNgn: 20_000,
  currency: 'NGN',
  allocations: [
    {
      batchId: '20000000-0000-4000-8000-000000000001',
      productId: PRODUCT_ID,
      farmerId: 'user-farmer',
      farmerName: 'Emem Bassey',
      farmerLga: 'Uyo',
      lga: 'Uyo',
      unit: 'basket',
      quantityAvailable: 12,
      quantity: 10,
      allocatedQuantity: 10,
      unitPriceKobo: 250_000,
      effectiveUnitPriceKobo: 200_000,
      unitPrice: 2500,
      effectiveUnitPrice: 2000,
      discountPercent: 20,
      lineTotalKobo: 2_000_000,
      lineTotalNgn: 20_000,
      lineTotal: 20_000,
      currency: 'NGN',
      harvestedAt: new Date('2026-12-19T00:00:00.000Z'),
      expiresAt: new Date('2026-12-21T00:00:00.000Z'),
      hoursLeft: 24,
      freshnessStatus: 'EXPIRING_SOON',
      spoilageRisk: 'MEDIUM',
      dispatchPriority: 'PRIORITY',
      storageNeeds: 'AMBIENT',
      transitAssessment: {
        estimatedTransitHours: 2,
        remainingAfterTransitHours: 22,
        transitWarning: 'NONE',
      },
    },
  ],
};

let activeUser: PublicUser | null = makeUser('DISTRIBUTOR');
let lastMatch:
  { distributor: { id: string; lga: string }; input: CreateProcurementMatchInput } | undefined;

const fakeProcurementService = {
  async match(
    distributor: { id: string; lga: string },
    input: CreateProcurementMatchInput,
  ): Promise<ProcurementMatchResponse> {
    lastMatch = { distributor, input };
    return MATCH_RESPONSE;
  },
};

const fakeAuthService = {
  async getSession() {
    if (!activeUser) return null;
    return {
      user: activeUser,
      session: {
        id: 'session-1',
        userId: activeUser.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in procurement integration test');
  },
};

@Module({
  controllers: [ProcurementController],
  providers: [
    { provide: ProcurementService, useValue: fakeProcurementService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class ProcurementTestModule {}

describe('Procurement match HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(ProcurementTestModule, {
      bodyParser: false,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('DISTRIBUTOR');
    lastMatch = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  test('POST /api/v1/procurement/match returns raw JSON allocation plan for DISTRIBUTOR', async () => {
    const response = await fetch(`${baseUrl}/api/v1/procurement/match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=distributor' },
      body: JSON.stringify({
        productId: PRODUCT_ID,
        quantityNeeded: 10,
        targetLgas: ['Uyo', 'Eket'],
        maxUnitPrice: 2500,
        requiredStorage: 'COOL_ROOM',
      }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as ProcurementMatchResponse & { data?: unknown };
    expect(body.requestedQuantity).toBe(10);
    expect(body.isFullyMatched).toBe(true);
    expect(body.currency).toBe('NGN');
    expect(body.estimatedTotalNgn).toBe(20_000);
    expect(body.allocations).toHaveLength(1);
    expect(body.data).toBeUndefined();
    expect(lastMatch).toEqual({
      distributor: { id: 'user-distributor', lga: 'Eket' },
      input: {
        productId: PRODUCT_ID,
        quantityNeeded: 10,
        targetLgas: ['Uyo', 'Eket'],
        maxUnitPrice: 2500,
        requiredStorage: 'COOL_ROOM',
      },
    });
  });

  test('enforces DISTRIBUTOR role and authentication', async () => {
    for (const role of ['FARMER', 'CUSTOMER', 'ADMIN'] as const) {
      activeUser = makeUser(role);
      const response = await fetch(`${baseUrl}/api/v1/procurement/match`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'session=other' },
        body: JSON.stringify({ productId: PRODUCT_ID, quantityNeeded: 1 }),
      });
      expect(response.status).toBe(403);
      const body = (await response.json()) as { error: string };
      expect(body.error).toBe('Forbidden');
    }
    expect(lastMatch).toBeUndefined();

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/procurement/match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productId: PRODUCT_ID, quantityNeeded: 1 }),
    });
    expect(anonymous.status).toBe(401);
  });

  test('validates bodies with raw JSON 400 errors', async () => {
    const invalidLga = await fetch(`${baseUrl}/api/v1/procurement/match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=distributor' },
      body: JSON.stringify({
        productId: PRODUCT_ID,
        quantityNeeded: 5,
        targetLgas: ['Lagos'],
      }),
    });
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(lgaBody.statusCode).toBe(400);
    expect(lgaBody.error).toBe('Bad Request');
    expect(lgaBody.issues?.[0].path).toContain('targetLgas');
    expect(lastMatch).toBeUndefined();

    const invalidQuantity = await fetch(`${baseUrl}/api/v1/procurement/match`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'session=distributor' },
      body: JSON.stringify({ productId: PRODUCT_ID, quantityNeeded: 0 }),
    });
    expect(invalidQuantity.status).toBe(400);
  });

  test('documents procurement matching in Swagger', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(document.paths['/api/v1/procurement/match']?.post).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('quantityNeeded');
    expect(serialized).toContain('estimatedTotalNgn');
    expect(serialized).toContain('allocations');
  });
});
