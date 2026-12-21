import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Module, NotFoundException, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { configureApp } from '../src/app.setup';
import { AuthService } from '../src/auth/auth.service';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import { ProductsController } from '../src/products/products.controller';
import type { ListProductsQuery, ProductDetailQuery } from '../src/products/product.schemas';
import { ProductsService } from '../src/products/products.service';
import type {
  ProductDetailResponse,
  ProductResponse,
  RetailBatchResponse,
} from '../src/products/products.util';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const MISSING_PRODUCT_ID = '10000000-0000-4000-8000-000000000999';

const PRODUCT_FIXTURE: ProductResponse = {
  id: PRODUCT_ID,
  name: 'Afang',
  localName: 'Afang',
  category: 'Leafy Vegetables',
  imageUrl: '/images/products/afang.jpg',
  isHeritage: true,
  story: 'Heritage story',
  prepGuide: 'Prep guide',
  storageTips: 'Storage tips',
  defaultShelfLifeHours: 48,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-02T00:00:00.000Z'),
};

const RETAIL_FIXTURE: RetailBatchResponse = {
  id: '20000000-0000-4000-8000-000000000001',
  productId: PRODUCT_ID,
  ownerId: 'seed-user-distributor-eket',
  ownerName: 'Idongesit Effiong',
  sourceBatchId: '20000000-0000-4000-8000-000000000000',
  lga: 'Eket',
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

let lastListQuery: ListProductsQuery | undefined;
let lastDetailCall: { id: string; query: ProductDetailQuery } | undefined;

const fakeProductsService = {
  async list(query: ListProductsQuery): Promise<ProductResponse[]> {
    lastListQuery = query;
    return [PRODUCT_FIXTURE];
  },
  async getById(id: string, query: ProductDetailQuery): Promise<ProductDetailResponse> {
    lastDetailCall = { id, query };
    if (id === MISSING_PRODUCT_ID) {
      throw new NotFoundException('Product not found');
    }
    return { ...PRODUCT_FIXTURE, retailStock: [RETAIL_FIXTURE] };
  },
};

const fakeAuthService = {
  async getSession() {
    return null;
  },
  async handleNodeRequest(): Promise<void> {
    throw new Error('not used in products integration test');
  },
};

@Module({
  controllers: [ProductsController],
  providers: [
    { provide: ProductsService, useValue: fakeProductsService },
    { provide: AuthService, useValue: fakeAuthService },
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class ProductsTestModule {}

describe('Products HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(ProductsTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/products returns a raw JSON array and forwards parsed filters', async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/products?heritage=true&category=Leafy%20Vegetables&search=afang`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const body = (await response.json()) as ProductResponse[] & { data?: unknown };
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Afang');
    expect(body[0].isHeritage).toBe(true);
    expect((body as { data?: unknown }).data).toBeUndefined();
    expect(lastListQuery).toEqual({
      heritage: true,
      category: 'Leafy Vegetables',
      search: 'afang',
    });
  });

  test('GET /api/v1/products rejects invalid filter values with raw JSON 400', async () => {
    const response = await fetch(`${baseUrl}/api/v1/products?heritage=sometimes`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(Array.isArray(body.issues)).toBe(true);
    expect(body.issues?.[0].path).toBe('heritage');
  });

  test('GET /api/v1/products/:id returns heritage content and linked retail stock', async () => {
    const response = await fetch(`${baseUrl}/api/v1/products/${PRODUCT_ID}?lga=Eket`);
    expect(response.status).toBe(200);

    const body = (await response.json()) as ProductDetailResponse & { data?: unknown };
    expect(body.id).toBe(PRODUCT_ID);
    expect(body.localName).toBe('Afang');
    expect(body.story).toBe('Heritage story');
    expect(body.prepGuide).toBe('Prep guide');
    expect(body.storageTips).toBe('Storage tips');
    expect(body.retailStock).toHaveLength(1);
    expect(body.retailStock[0].lga).toBe('Eket');
    expect(body.retailStock[0].effectiveUnitPrice).toBe(2000);
    expect(body.retailStock[0].currency).toBe('NGN');
    expect(body.data).toBeUndefined();
    expect(lastDetailCall).toEqual({ id: PRODUCT_ID, query: { lga: 'Eket' } });
  });

  test('GET /api/v1/products/:id validates LGA and UUID params', async () => {
    const invalidLga = await fetch(`${baseUrl}/api/v1/products/${PRODUCT_ID}?lga=Lagos`);
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as {
      statusCode: number;
      issues?: Array<{ path: string }>;
    };
    expect(lgaBody.statusCode).toBe(400);
    expect(lgaBody.issues?.[0].path).toBe('lga');

    const invalidId = await fetch(`${baseUrl}/api/v1/products/not-a-uuid`);
    expect(invalidId.status).toBe(400);
    const idBody = (await invalidId.json()) as {
      statusCode: number;
      issues?: Array<{ path: string }>;
    };
    expect(idBody.statusCode).toBe(400);
    expect(idBody.issues?.[0].path).toBe('id');
  });

  test('GET /api/v1/products/:id returns raw JSON 404 for unknown products', async () => {
    const response = await fetch(`${baseUrl}/api/v1/products/${MISSING_PRODUCT_ID}`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(404);
    expect(body.error).toBe('Not Found');
    expect(body.message).toBe('Product not found');
    expect(body.data).toBeUndefined();
  });

  test('Swagger docs document product list and detail routes with the LGA enum', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, unknown>;
      components?: { schemas?: Record<string, unknown> };
    };
    expect(document.paths['/api/v1/products']).toBeDefined();
    expect(document.paths['/api/v1/products/{id}']).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('"retailStock"');
    expect(serialized).toContain('NGN');
    expect(serialized).toContain('Urue-Offong/Oruko');
  });
});
