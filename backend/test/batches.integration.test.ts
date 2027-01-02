import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  ForbiddenException,
  Module,
  NotFoundException,
  type INestApplication,
} from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import type { CreateBatchInput, UpdateBatchInput } from '../src/batches/batch.schemas';
import { BatchesController } from '../src/batches/batches.controller';
import { BatchesService } from '../src/batches/batches.service';
import type { BatchResponse } from '../src/batches/batches.util';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const MISSING_BATCH_ID = '20000000-0000-4000-8000-000000000999';
const SOURCE_BATCH_ID = '20000000-0000-4000-8000-000000000000';
const FARMER_ID = 'user-farmer';

function makeUser(role: PublicUser['role'], id = `user-${role.toLowerCase()}`): PublicUser {
  return {
    id,
    name: 'Akpan Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const BATCH_FIXTURE: BatchResponse = {
  id: BATCH_ID,
  productId: PRODUCT_ID,
  ownerId: FARMER_ID,
  sourceBatchId: SOURCE_BATCH_ID,
  lga: 'Uyo',
  unit: 'bundle',
  quantityAvailable: 12,
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-22T00:00:00.000Z'),
  hoursLeft: 42,
  freshnessStatus: 'EXPIRING_SOON',
  discountPercent: 20,
  unitPriceKobo: 250_000,
  effectiveUnitPriceKobo: 200_000,
  unitPrice: 2500,
  effectiveUnitPrice: 2000,
  currency: 'NGN',
  isBuyable: true,
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  updatedAt: new Date('2026-12-20T00:00:00.000Z'),
};

const EXPIRED_BATCH_FIXTURE: BatchResponse = {
  ...BATCH_FIXTURE,
  id: '20000000-0000-4000-8000-000000000002',
  sourceBatchId: null,
  expiresAt: new Date('2026-12-19T00:00:00.000Z'),
  hoursLeft: -6,
  freshnessStatus: 'EXPIRED',
  discountPercent: 0,
  effectiveUnitPriceKobo: 250_000,
  effectiveUnitPrice: 2500,
  isBuyable: false,
};

let activeUser: PublicUser | null = makeUser('FARMER', FARMER_ID);
let lastCreate: { ownerId: string; input: CreateBatchInput } | undefined;
let lastListMineOwner: string | undefined;
let lastUpdate: { id: string; ownerId: string; input: UpdateBatchInput } | undefined;

const fakeBatchesService = {
  async create(ownerId: string, input: CreateBatchInput): Promise<BatchResponse> {
    lastCreate = { ownerId, input };
    if (input.productId !== PRODUCT_ID) {
      throw new NotFoundException('Product not found');
    }
    return { ...BATCH_FIXTURE, ownerId };
  },
  async listMine(ownerId: string): Promise<BatchResponse[]> {
    lastListMineOwner = ownerId;
    return [BATCH_FIXTURE, EXPIRED_BATCH_FIXTURE];
  },
  async getById(id: string): Promise<BatchResponse> {
    if (id === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    return { ...BATCH_FIXTURE, id };
  },
  async update(id: string, ownerId: string, input: UpdateBatchInput): Promise<BatchResponse> {
    lastUpdate = { id, ownerId, input };
    if (id === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    if (ownerId !== FARMER_ID) {
      throw new ForbiddenException('You can only update your own batches');
    }
    return {
      ...BATCH_FIXTURE,
      id,
      unitPrice: input.unitPrice ?? BATCH_FIXTURE.unitPrice,
      quantityAvailable: input.quantityAvailable ?? BATCH_FIXTURE.quantityAvailable,
    };
  },
};

const fakeAuthService = {
  async getSession() {
    if (!activeUser) {
      return null;
    }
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
    throw new Error('not used in batches integration test');
  },
};

@Module({
  controllers: [BatchesController],
  providers: [
    { provide: BatchesService, useValue: fakeBatchesService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class BatchesTestModule {}

describe('Batches HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(BatchesTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('FARMER', FARMER_ID);
    lastCreate = undefined;
    lastListMineOwner = undefined;
    lastUpdate = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  function authHeaders(cookie = 'session=farmer'): Record<string, string> {
    return { 'content-type': 'application/json', cookie };
  }

  test('POST /api/v1/batches creates a farmer batch and returns raw JSON', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        lga: 'Uyo',
        unit: ' bundle ',
        quantityAvailable: 25,
        unitPrice: 2500,
        harvestedAt: '2026-12-20T00:00:00.000Z',
        expiresAt: '2026-12-22T00:00:00.000Z',
      }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as BatchResponse & { data?: unknown };
    expect(body.id).toBe(BATCH_ID);
    expect(body.unitPrice).toBe(2500);
    expect(body.currency).toBe('NGN');
    expect(body.data).toBeUndefined();
    expect(lastCreate).toEqual({
      ownerId: FARMER_ID,
      input: {
        productId: PRODUCT_ID,
        lga: 'Uyo',
        unit: 'bundle',
        quantityAvailable: 25,
        unitPrice: 2500,
        harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
        expiresAt: new Date('2026-12-22T00:00:00.000Z'),
        storageNeeds: 'AMBIENT',
      },
    });
  });

  test('POST /api/v1/batches enforces FARMER role and authentication', async () => {
    const payload = JSON.stringify({
      productId: PRODUCT_ID,
      lga: 'Uyo',
      unit: 'bundle',
      quantityAvailable: 25,
      unitPrice: 2500,
    });

    activeUser = makeUser('DISTRIBUTOR');
    const distributor = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(distributor.status).toBe(403);
    const distributorBody = (await distributor.json()) as Record<string, unknown>;
    expect(distributorBody.error).toBe('Forbidden');

    activeUser = makeUser('CUSTOMER');
    const customer = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(customer.status).toBe(403);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(anonymous.status).toBe(401);
    const anonymousBody = (await anonymous.json()) as Record<string, unknown>;
    expect(anonymousBody.error).toBe('Unauthorized');
  });

  test('POST /api/v1/batches rejects invalid payloads with raw JSON 400', async () => {
    const invalidLga = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        lga: 'Lagos',
        unit: 'bundle',
        quantityAvailable: 10,
        unitPrice: 2500,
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
    expect(lgaBody.issues?.[0].path).toBe('lga');

    const invalidTimeline = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        lga: 'Uyo',
        unit: 'bundle',
        quantityAvailable: 10,
        unitPrice: 2500,
        harvestedAt: '2026-12-22T00:00:00.000Z',
        expiresAt: '2026-12-20T00:00:00.000Z',
      }),
    });
    expect(invalidTimeline.status).toBe(400);
    const timelineBody = (await invalidTimeline.json()) as {
      issues?: Array<{ path: string }>;
    };
    expect(timelineBody.issues?.[0].path).toBe('expiresAt');

    const invalidPrice = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        lga: 'Uyo',
        unit: 'bundle',
        quantityAvailable: 10,
        unitPrice: 0,
      }),
    });
    expect(invalidPrice.status).toBe(400);
    const priceBody = (await invalidPrice.json()) as { issues?: Array<{ path: string }> };
    expect(priceBody.issues?.[0].path).toBe('unitPrice');
  });

  test('POST /api/v1/batches returns raw JSON 404 for unknown products', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: '10000000-0000-4000-8000-000000000999',
        lga: 'Uyo',
        unit: 'bundle',
        quantityAvailable: 10,
        unitPrice: 2500,
      }),
    });
    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(404);
    expect(body.message).toBe('Product not found');
    expect(body.data).toBeUndefined();
  });

  test('GET /api/v1/batches/mine returns owner history including EXPIRED batches', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/mine`, {
      headers: { cookie: 'session=farmer' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as BatchResponse[] & { data?: unknown };
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(2);
    expect(body.map((batch) => batch.freshnessStatus)).toEqual(['EXPIRING_SOON', 'EXPIRED']);
    expect((body as { data?: unknown }).data).toBeUndefined();
    expect(lastListMineOwner).toBe(FARMER_ID);

    activeUser = null;
    const unauthorized = await fetch(`${baseUrl}/api/v1/batches/mine`);
    expect(unauthorized.status).toBe(401);
  });

  test('GET /api/v1/batches/dispatch-queue validates destinationLga', async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/batches/dispatch-queue?destinationLga=Lagos`,
      { headers: authHeaders() },
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { issues?: Array<{ path: string }> };
    expect(body.issues?.[0].path).toBe('destinationLga');
  });

  test('GET /api/v1/batches/:id returns freshness and sourceBatchId', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as BatchResponse & { data?: unknown };
    expect(body.id).toBe(BATCH_ID);
    expect(body.sourceBatchId).toBe(SOURCE_BATCH_ID);
    expect(body.freshnessStatus).toBe('EXPIRING_SOON');
    expect(body.effectiveUnitPrice).toBe(2000);
    expect(body.currency).toBe('NGN');
    expect(body.data).toBeUndefined();

    const invalidId = await fetch(`${baseUrl}/api/v1/batches/not-a-uuid`);
    expect(invalidId.status).toBe(400);
    const invalidBody = (await invalidId.json()) as {
      statusCode: number;
      issues?: Array<{ path: string }>;
    };
    expect(invalidBody.statusCode).toBe(400);
    expect(invalidBody.issues?.[0].path).toBe('id');

    const missing = await fetch(`${baseUrl}/api/v1/batches/${MISSING_BATCH_ID}`);
    expect(missing.status).toBe(404);
    const missingBody = (await missing.json()) as Record<string, unknown>;
    expect(missingBody.message).toBe('Batch not found');
  });

  test('PATCH /api/v1/batches/:id updates only price/quantity for the owner', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ unitPrice: 2750, quantityAvailable: 8 }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as BatchResponse & { data?: unknown };
    expect(body.unitPrice).toBe(2750);
    expect(body.quantityAvailable).toBe(8);
    expect(body.data).toBeUndefined();
    expect(lastUpdate).toEqual({
      id: BATCH_ID,
      ownerId: FARMER_ID,
      input: { unitPrice: 2750, quantityAvailable: 8 },
    });

    const rejectsShelfLife = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({
        unitPrice: 2750,
        expiresAt: '2027-01-01T00:00:00.000Z',
      }),
    });
    expect(rejectsShelfLife.status).toBe(400);
    const rejectedBody = (await rejectsShelfLife.json()) as {
      statusCode: number;
      issues?: unknown[];
    };
    expect(rejectedBody.statusCode).toBe(400);
    expect(Array.isArray(rejectedBody.issues)).toBe(true);

    const emptyUpdate = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({}),
    });
    expect(emptyUpdate.status).toBe(400);

    activeUser = makeUser('DISTRIBUTOR');
    const nonOwner = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ unitPrice: 2750 }),
    });
    expect(nonOwner.status).toBe(403);
    const nonOwnerBody = (await nonOwner.json()) as Record<string, unknown>;
    expect(nonOwnerBody.error).toBe('Forbidden');

    activeUser = null;
    const unauthorized = await fetch(`${baseUrl}/api/v1/batches/${BATCH_ID}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unitPrice: 2750 }),
    });
    expect(unauthorized.status).toBe(401);
  });

  test('PATCH /api/v1/batches/:id returns 404 for unknown batches', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${MISSING_BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantityAvailable: 0 }),
    });
    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.message).toBe('Batch not found');
  });

  test('Swagger docs document batch routes and the LGA enum', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(document.paths['/api/v1/batches']?.post).toBeDefined();
    expect(document.paths['/api/v1/batches/mine']?.get).toBeDefined();
    expect(document.paths['/api/v1/batches/{id}']?.get).toBeDefined();
    expect(document.paths['/api/v1/batches/{id}']?.patch).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('sourceBatchId');
    expect(serialized).toContain('Urue-Offong/Oruko');
    expect(serialized).toContain('NGN');
  });
});
