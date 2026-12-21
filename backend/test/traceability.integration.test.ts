import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  ConflictException,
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
import { BatchesController } from '../src/batches/batches.controller';
import { BatchesService } from '../src/batches/batches.service';
import type {
  BatchResponse,
  MarketplaceBatchResponse,
  TraceabilityResponse,
} from '../src/batches/batches.util';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';

const ORIGIN_BATCH_ID = '20000000-0000-4000-8000-000000000001';
const CHILD_BATCH_ID = '20000000-0000-4000-8000-000000000002';
const MISSING_BATCH_ID = '20000000-0000-4000-8000-000000000999';
const CYCLIC_BATCH_ID = '20000000-0000-4000-8000-000000000003';

function makeUser(role: PublicUser['role'] = 'FARMER'): PublicUser {
  return {
    id: 'seed-user-farmer-uyo',
    name: 'Emmanuel Akpan',
    email: 'farmer@cropbridge.test',
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const HARVESTED_AT = new Date('2026-12-19T08:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-23T08:00:00.000Z');

const TRACEABILITY_FIXTURE: TraceabilityResponse = {
  batchId: CHILD_BATCH_ID,
  productId: '10000000-0000-4000-8000-000000000001',
  productName: 'Cocoyam',
  productLocalName: 'Ede',
  originBatchId: ORIGIN_BATCH_ID,
  originFarmerId: 'seed-user-farmer-uyo',
  originFarmerName: 'Emmanuel Akpan',
  originLga: 'Uyo',
  harvestedAt: HARVESTED_AT,
  expiresAt: EXPIRES_AT,
  shelfLifePreserved: true,
  chain: [
    {
      batchId: ORIGIN_BATCH_ID,
      productId: '10000000-0000-4000-8000-000000000001',
      ownerId: 'seed-user-farmer-uyo',
      ownerName: 'Emmanuel Akpan',
      ownerRole: 'FARMER',
      sourceBatchId: null,
      lga: 'Uyo',
      unit: 'basket',
      quantityAvailable: 5,
      unitPriceKobo: 250_000,
      unitPrice: 2500,
      harvestedAt: HARVESTED_AT,
      expiresAt: EXPIRES_AT,
      createdAt: new Date('2026-12-19T08:00:00.000Z'),
    },
    {
      batchId: CHILD_BATCH_ID,
      productId: '10000000-0000-4000-8000-000000000001',
      ownerId: 'seed-user-distributor-eket',
      ownerName: 'Idongesit Effiong',
      ownerRole: 'DISTRIBUTOR',
      sourceBatchId: ORIGIN_BATCH_ID,
      lga: 'Eket',
      unit: 'basket',
      quantityAvailable: 5,
      unitPriceKobo: 250_000,
      unitPrice: 2500,
      harvestedAt: HARVESTED_AT,
      expiresAt: EXPIRES_AT,
      createdAt: new Date('2026-12-20T08:00:00.000Z'),
    },
  ],
};

let lastTraceabilityId: string | undefined;

const fakeBatchesService = {
  async create(): Promise<BatchResponse> {
    throw new Error('not used in traceability integration test');
  },
  async listMine(): Promise<BatchResponse[]> {
    throw new Error('not used in traceability integration test');
  },
  async listWholesale(): Promise<MarketplaceBatchResponse[]> {
    throw new Error('not used in traceability integration test');
  },
  async listRetail(): Promise<MarketplaceBatchResponse[]> {
    throw new Error('not used in traceability integration test');
  },
  async getById(): Promise<BatchResponse> {
    throw new Error('not used in traceability integration test');
  },
  async update(): Promise<BatchResponse> {
    throw new Error('not used in traceability integration test');
  },
  async getTraceability(id: string): Promise<TraceabilityResponse> {
    lastTraceabilityId = id;
    if (id === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    if (id === CYCLIC_BATCH_ID) {
      throw new ConflictException('Batch traceability chain contains a cycle');
    }
    return TRACEABILITY_FIXTURE;
  },
};

const fakeAuthService = {
  async getSession() {
    return {
      user: makeUser(),
      session: {
        id: 'session-1',
        userId: 'seed-user-farmer-uyo',
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in traceability integration test');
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
class TraceabilityTestModule {}

describe('Batch traceability HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(TraceabilityTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    lastTraceabilityId = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/batches/:id/traceability is public and returns the raw JSON chain', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${CHILD_BATCH_ID}/traceability`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as TraceabilityResponse & { data?: unknown };
    expect(body.batchId).toBe(CHILD_BATCH_ID);
    expect(body.originBatchId).toBe(ORIGIN_BATCH_ID);
    expect(body.originFarmerName).toBe('Emmanuel Akpan');
    expect(body.originLga).toBe('Uyo');
    expect(body.harvestedAt).toBe(HARVESTED_AT.toISOString());
    expect(body.expiresAt).toBe(EXPIRES_AT.toISOString());
    expect(body.shelfLifePreserved).toBe(true);
    expect(body.chain.map((step) => step.batchId)).toEqual([ORIGIN_BATCH_ID, CHILD_BATCH_ID]);
    expect(body.chain[0]?.ownerRole).toBe('FARMER');
    expect(body.chain[1]?.sourceBatchId).toBe(ORIGIN_BATCH_ID);
    expect(body.data).toBeUndefined();
    expect(lastTraceabilityId).toBe(CHILD_BATCH_ID);
  });

  test('GET /api/v1/batches/:id/traceability returns raw JSON 404 for unknown batches', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${MISSING_BATCH_ID}/traceability`);

    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(404);
    expect(body.message).toBe('Batch not found');
  });

  test('GET /api/v1/batches/:id/traceability rejects non-UUID ids with raw JSON 400', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/not-a-uuid/traceability`);

    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(body.issues?.[0]?.path).toBe('id');
    expect(lastTraceabilityId).toBeUndefined();
  });

  test('GET /api/v1/batches/:id/traceability maps broken/cyclic chains to raw JSON 409', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/${CYCLIC_BATCH_ID}/traceability`);

    expect(response.status).toBe(409);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(409);
    expect(body.message).toBe('Batch traceability chain contains a cycle');
  });
});
