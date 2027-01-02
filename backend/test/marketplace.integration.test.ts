import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Module, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import type { PublicUser } from '../src/auth/auth.types';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import type { ListMarketplaceBatchesQuery } from '../src/batches/batch.schemas';
import { BatchesController } from '../src/batches/batches.controller';
import { BatchesService } from '../src/batches/batches.service';
import type { BatchResponse, MarketplaceBatchResponse } from '../src/batches/batches.util';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const FARMER_BATCH_ID = '20000000-0000-4000-8000-000000000001';
const DISTRIBUTOR_BATCH_ID = '20000000-0000-4000-8000-000000000002';
const FARMER_ID = 'seed-user-farmer-uyo';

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

const PRODUCT_SUMMARY = {
  id: PRODUCT_ID,
  name: 'Atama',
  localName: 'Atama',
  category: 'Leafy Vegetables',
  imageUrl: '/images/products/atama.jpg',
  isHeritage: true,
};

const WHOLESALE_BATCH: MarketplaceBatchResponse = {
  id: FARMER_BATCH_ID,
  productId: PRODUCT_ID,
  ownerId: FARMER_ID,
  ownerName: 'Emmanuel Akpan',
  product: PRODUCT_SUMMARY,
  sourceBatchId: null,
  lga: 'Uyo',
  unit: 'basket',
  quantityAvailable: 12,
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-21T00:00:00.000Z'),
  hoursLeft: 18,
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

const RETAIL_BATCH: MarketplaceBatchResponse = {
  ...WHOLESALE_BATCH,
  id: DISTRIBUTOR_BATCH_ID,
  ownerId: 'seed-user-distributor-eket',
  ownerName: 'Idongesit Effiong',
  sourceBatchId: FARMER_BATCH_ID,
  lga: 'Eket',
  expiresAt: new Date('2026-12-23T00:00:00.000Z'),
  hoursLeft: 66,
  freshnessStatus: 'FRESH',
  discountPercent: 0,
  effectiveUnitPriceKobo: 250_000,
  effectiveUnitPrice: 2500,
};

let activeUser: PublicUser | null = makeUser('DISTRIBUTOR');
let lastWholesaleQuery: ListMarketplaceBatchesQuery | undefined;
let lastRetailQuery: ListMarketplaceBatchesQuery | undefined;
let lastMineOwner: string | undefined;
let getByIdCalls = 0;

const fakeBatchesService = {
  async listMine(ownerId: string): Promise<BatchResponse[]> {
    lastMineOwner = ownerId;
    return [WHOLESALE_BATCH];
  },
  async listWholesale(query: ListMarketplaceBatchesQuery): Promise<MarketplaceBatchResponse[]> {
    lastWholesaleQuery = query;
    return [WHOLESALE_BATCH];
  },
  async listRetail(query: ListMarketplaceBatchesQuery): Promise<MarketplaceBatchResponse[]> {
    lastRetailQuery = query;
    return [WHOLESALE_BATCH, RETAIL_BATCH];
  },
  async getById(id: string): Promise<BatchResponse> {
    getByIdCalls += 1;
    return { ...WHOLESALE_BATCH, id };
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
    throw new Error('not used in marketplace integration test');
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
class MarketplaceTestModule {}

describe('Marketplace discovery HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(MarketplaceTestModule, {
      bodyParser: false,
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('DISTRIBUTOR');
    lastWholesaleQuery = undefined;
    lastRetailQuery = undefined;
    lastMineOwner = undefined;
    getByIdCalls = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/batches/wholesale requires DISTRIBUTOR role', async () => {
    const ok = await fetch(`${baseUrl}/api/v1/batches/wholesale`, {
      headers: { cookie: 'session=distributor' },
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as MarketplaceBatchResponse[] & { data?: unknown };
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0]?.id).toBe(FARMER_BATCH_ID);
    expect(body[0]?.ownerName).toBe('Emmanuel Akpan');
    expect(body[0]?.product).toEqual(PRODUCT_SUMMARY);
    expect(body[0]?.currency).toBe('NGN');
    expect(body[0]?.effectiveUnitPrice).toBe(2000);
    expect(body.data).toBeUndefined();
    expect(lastWholesaleQuery).toEqual({});

    activeUser = makeUser('FARMER', FARMER_ID);
    const farmer = await fetch(`${baseUrl}/api/v1/batches/wholesale`, {
      headers: { cookie: 'session=farmer' },
    });
    expect(farmer.status).toBe(403);
    const farmerBody = (await farmer.json()) as Record<string, unknown>;
    expect(farmerBody.error).toBe('Forbidden');

    activeUser = makeUser('CUSTOMER');
    const customer = await fetch(`${baseUrl}/api/v1/batches/wholesale`, {
      headers: { cookie: 'session=customer' },
    });
    expect(customer.status).toBe(403);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/batches/wholesale`);
    expect(anonymous.status).toBe(401);
    const anonymousBody = (await anonymous.json()) as Record<string, unknown>;
    expect(anonymousBody.error).toBe('Unauthorized');
  });

  test('GET /api/v1/batches/wholesale parses discovery filters', async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/batches/wholesale?productId=${PRODUCT_ID}&lga=Uyo&expiringSoon=true&heritage=true`,
      { headers: { cookie: 'session=distributor' } },
    );
    expect(response.status).toBe(200);
    expect(lastWholesaleQuery).toEqual({
      productId: PRODUCT_ID,
      lga: 'Uyo',
      expiringSoon: true,
      heritage: true,
    });
  });

  test('GET /api/v1/batches/wholesale parses multi-LGA, storage, quantity and spoilage filters', async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/batches/wholesale?lgas=Uyo,Ikot%20Ekpene&storageNeeds=CHILLED&minQuantity=10&spoilageRisk=MEDIUM&destinationLga=Eket`,
      { headers: { cookie: 'session=distributor' } },
    );
    expect(response.status).toBe(200);
    expect(lastWholesaleQuery).toEqual({
      lgas: ['Uyo', 'Ikot Ekpene'],
      storageNeeds: 'CHILLED',
      minQuantity: 10,
      spoilageRisk: 'MEDIUM',
      destinationLga: 'Eket',
    });

    const invalidLgas = await fetch(`${baseUrl}/api/v1/batches/wholesale?lgas=Uyo,Lagos`, {
      headers: { cookie: 'session=distributor' },
    });
    expect(invalidLgas.status).toBe(400);
    const invalidBody = (await invalidLgas.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(invalidBody.statusCode).toBe(400);
    expect(invalidBody.error).toBe('Bad Request');
    expect(invalidBody.issues?.[0].path).toBe('lgas');
  });

  test('GET /api/v1/batches/retail is public and returns FEFO listings as raw JSON', async () => {
    const response = await fetch(`${baseUrl}/api/v1/batches/retail`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as MarketplaceBatchResponse[] & { data?: unknown };
    expect(Array.isArray(body)).toBe(true);
    expect(body.map((batch) => batch.id)).toEqual([FARMER_BATCH_ID, DISTRIBUTOR_BATCH_ID]);
    expect(body.map((batch) => batch.freshnessStatus)).toEqual(['EXPIRING_SOON', 'FRESH']);
    expect(body.data).toBeUndefined();
    expect(lastRetailQuery).toEqual({});
  });

  test('GET /api/v1/batches/retail validates filters with raw JSON 400', async () => {
    const invalidLga = await fetch(`${baseUrl}/api/v1/batches/retail?lga=Lagos`);
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(lgaBody.statusCode).toBe(400);
    expect(lgaBody.error).toBe('Bad Request');
    expect(lgaBody.issues?.[0].path).toBe('lga');
    expect(lastRetailQuery).toBeUndefined();

    const invalidProduct = await fetch(`${baseUrl}/api/v1/batches/retail?productId=nope`);
    expect(invalidProduct.status).toBe(400);
    const productBody = (await invalidProduct.json()) as { issues?: Array<{ path: string }> };
    expect(productBody.issues?.[0].path).toBe('productId');

    const invalidFlag = await fetch(`${baseUrl}/api/v1/batches/retail?expiringSoon=maybe`);
    expect(invalidFlag.status).toBe(400);
    const flagBody = (await invalidFlag.json()) as { issues?: Array<{ path: string }> };
    expect(flagBody.issues?.[0].path).toBe('expiringSoon');
  });

  test('static marketplace routes are never captured by /batches/:id', async () => {
    const mine = await fetch(`${baseUrl}/api/v1/batches/mine`, {
      headers: { cookie: 'session=distributor' },
    });
    expect(mine.status).toBe(200);
    expect(lastMineOwner).toBe(makeUser('DISTRIBUTOR').id);

    const wholesale = await fetch(`${baseUrl}/api/v1/batches/wholesale`, {
      headers: { cookie: 'session=distributor' },
    });
    const retail = await fetch(`${baseUrl}/api/v1/batches/retail`);
    expect(wholesale.status).toBe(200);
    expect(retail.status).toBe(200);
    expect(lastWholesaleQuery).toBeDefined();
    expect(lastRetailQuery).toBeDefined();
    expect(getByIdCalls).toBe(0);
  });

  test('Swagger docs document marketplace routes, filters, product summary and LGAs', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(document.paths['/api/v1/batches/wholesale']?.get).toBeDefined();
    expect(document.paths['/api/v1/batches/retail']?.get).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('ownerName');
    expect(serialized).toContain('isHeritage');
    expect(serialized).toContain('expiringSoon');
    expect(serialized).toContain('Urue-Offong/Oruko');
    expect(serialized).toContain('NGN');
  });
});
