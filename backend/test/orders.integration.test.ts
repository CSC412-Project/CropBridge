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
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import type {
  CreateRetailOrderInput,
  CreateRetailRouteInput,
  CreateWholesaleOrderInput,
} from '../src/orders/order.schemas';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersService } from '../src/orders/orders.service';
import type { OrderResponse } from '../src/orders/orders.util';
import type { RetailRoutePlan } from '../src/orders/retail-routing.util';

const SELLER_ID = 'seed-user-farmer-uyo';
const MISSING_SELLER_ID = 'seed-user-missing';
const BUYER_ID = 'seed-user-distributor-eket';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const CUSTOMER_ID = 'seed-user-customer-abak';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const SECOND_BATCH_ID = '20000000-0000-4000-8000-000000000002';
const EXPIRED_BATCH_ID = '20000000-0000-4000-8000-000000000003';
const MISSING_BATCH_ID = '20000000-0000-4000-8000-000000000999';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';
const MISSING_ORDER_ID = '30000000-0000-4000-8000-000000000999';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';

function makeUser(role: PublicUser['role'], id = `user-${role.toLowerCase()}`): PublicUser {
  return {
    id,
    name: 'Idongesit Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Eket',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const ORDER_FIXTURE: OrderResponse = {
  id: ORDER_ID,
  orderType: 'WHOLESALE',
  buyerId: BUYER_ID,
  sellerId: SELLER_ID,
  status: 'PENDING',
  paymentMethod: null,
  currency: 'NGN',
  totalAmountKobo: 1_240_000,
  totalAmount: 12_400,
  deliveryLga: 'Eket',
  createdAt: new Date('2026-12-21T00:00:00.000Z'),
  updatedAt: new Date('2026-12-21T00:00:00.000Z'),
  items: [
    {
      id: '40000000-0000-4000-8000-000000000001',
      batchId: BATCH_ID,
      quantity: 2,
      unitPriceAtPurchaseKobo: 250_000,
      unitPriceAtPurchase: 2500,
      discountPercentApplied: 0,
      lineTotalKobo: 500_000,
      lineTotal: 5000,
    },
    {
      id: '40000000-0000-4000-8000-000000000002',
      batchId: SECOND_BATCH_ID,
      quantity: 3,
      unitPriceAtPurchaseKobo: 80_000,
      unitPriceAtPurchase: 800,
      discountPercentApplied: 20,
      lineTotalKobo: 240_000,
      lineTotal: 2400,
    },
  ],
};

let activeUser: PublicUser | null = makeUser('DISTRIBUTOR', BUYER_ID);
let lastCreate: { buyerId: string; input: CreateWholesaleOrderInput } | undefined;
let lastRetailCreate: { buyerId: string; input: CreateRetailOrderInput } | undefined;
let lastRetailRoute: CreateRetailRouteInput | undefined;
let lastStatusUpdate:
  | {
      orderId: string;
      actorId: string;
      status: OrderResponse['status'];
      note?: string;
    }
  | undefined;

const RETAIL_FIXTURE: OrderResponse = {
  ...ORDER_FIXTURE,
  orderType: 'RETAIL',
  buyerId: CUSTOMER_ID,
  sellerId: DISTRIBUTOR_ID,
  paymentMethod: 'MOCK_PAID',
};

const RETAIL_ROUTE_FIXTURE: RetailRoutePlan = {
  productId: PRODUCT_ID,
  deliveryLga: 'Abak',
  requestedQuantity: 2,
  allocatedQuantity: 2,
  shortfallQuantity: 0,
  isFullyMatched: true,
  estimatedTotalKobo: 400_000,
  estimatedTotalNgn: 4000,
  currency: 'NGN',
  recommendedDistributors: [
    {
      userId: DISTRIBUTOR_ID,
      businessName: 'Eket Fresh Depot',
      lga: 'Eket',
      coverageLgas: ['Eket', 'Abak'],
      storageCapacity: 'COOL_ROOM',
      allocatedQuantity: 2,
      estimatedTotalKobo: 400_000,
      estimatedTotalNgn: 4000,
      currency: 'NGN',
      batches: [
        {
          batchId: BATCH_ID,
          productId: PRODUCT_ID,
          distributorId: DISTRIBUTOR_ID,
          businessName: 'Eket Fresh Depot',
          lga: 'Eket',
          unit: 'bundle',
          quantityAvailable: 10,
          quantity: 2,
          allocatedQuantity: 2,
          unitPriceKobo: 250_000,
          effectiveUnitPriceKobo: 200_000,
          unitPrice: 2500,
          effectiveUnitPrice: 2000,
          discountPercent: 20,
          lineTotalKobo: 400_000,
          lineTotalNgn: 4000,
          lineTotal: 4000,
          currency: 'NGN',
          harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
          expiresAt: new Date('2026-12-22T00:00:00.000Z'),
          hoursLeft: 42,
          freshnessStatus: 'EXPIRING_SOON',
          transitAssessment: {
            estimatedTransitHours: 2,
            remainingAfterTransitHours: 40,
            transitWarning: 'NONE',
          },
        },
      ],
    },
  ],
  selectedBatches: [],
};

RETAIL_ROUTE_FIXTURE.selectedBatches = [...RETAIL_ROUTE_FIXTURE.recommendedDistributors[0].batches];

const fakeOrdersService = {
  async createWholesale(buyerId: string, input: CreateWholesaleOrderInput): Promise<OrderResponse> {
    lastCreate = { buyerId, input };
    if (input.sellerId === MISSING_SELLER_ID) {
      throw new NotFoundException('Seller not found');
    }
    if (input.items.some((item) => item.batchId === MISSING_BATCH_ID)) {
      throw new NotFoundException(`Batch ${MISSING_BATCH_ID} not found`);
    }
    if (input.items.some((item) => item.batchId === EXPIRED_BATCH_ID)) {
      throw new ConflictException(`Batch ${EXPIRED_BATCH_ID} has expired`);
    }
    return { ...ORDER_FIXTURE, buyerId };
  },
  async createRetail(buyerId: string, input: CreateRetailOrderInput): Promise<OrderResponse> {
    lastRetailCreate = { buyerId, input: { ...input, acknowledgeTransitRisk: false } };
    if (input.sellerId === MISSING_SELLER_ID) {
      throw new NotFoundException('Seller not found');
    }
    if (input.items.some((item) => item.batchId === MISSING_BATCH_ID)) {
      throw new NotFoundException(`Batch ${MISSING_BATCH_ID} not found`);
    }
    if (input.items.some((item) => item.batchId === EXPIRED_BATCH_ID)) {
      throw new ConflictException(`Batch ${EXPIRED_BATCH_ID} has expired`);
    }
    return {
      ...RETAIL_FIXTURE,
      buyerId,
      paymentMethod: input.paymentMethod,
      deliveryLga: input.deliveryLga,
    };
  },
  async routeRetail(input: CreateRetailRouteInput): Promise<RetailRoutePlan> {
    lastRetailRoute = input;
    return RETAIL_ROUTE_FIXTURE;
  },
  async updateStatus(
    orderId: string,
    actorId: string,
    status: OrderResponse['status'],
    note?: string,
  ): Promise<OrderResponse> {
    lastStatusUpdate = {
      orderId,
      actorId,
      status,
      ...(note === undefined ? {} : { note }),
    };
    if (orderId === MISSING_ORDER_ID) {
      throw new NotFoundException('Order not found');
    }
    if (actorId === BUYER_ID && status === 'CONFIRMED') {
      throw new ConflictException('Cannot transition order from PENDING to CONFIRMED');
    }
    return { ...ORDER_FIXTURE, status };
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
    throw new Error('not used in orders integration test');
  },
};

@Module({
  controllers: [OrdersController],
  providers: [
    { provide: OrdersService, useValue: fakeOrdersService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class OrdersTestModule {}

function wholesaleBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    sellerId: SELLER_ID,
    deliveryLga: 'Eket',
    items: [
      { batchId: BATCH_ID, quantity: 2 },
      { batchId: SECOND_BATCH_ID, quantity: 3 },
    ],
    acknowledgeTransitRisk: false,
    ...overrides,
  });
}

function retailBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    sellerId: DISTRIBUTOR_ID,
    deliveryLga: 'Abak',
    paymentMethod: 'MOCK_PAID',
    items: [
      { batchId: BATCH_ID, quantity: 1 },
      { batchId: SECOND_BATCH_ID, quantity: 2 },
    ],
    acknowledgeTransitRisk: false,
    ...overrides,
  });
}

describe('Orders HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(OrdersTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('DISTRIBUTOR', BUYER_ID);
    lastCreate = undefined;
    lastRetailCreate = undefined;
    lastRetailRoute = undefined;
    lastStatusUpdate = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  function authHeaders(): Record<string, string> {
    return { 'content-type': 'application/json', cookie: 'session=distributor' };
  }

  test('POST /api/v1/orders/wholesale creates a raw JSON PENDING order', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ paymentMethod: 'PAY_ON_DELIVERY' }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as OrderResponse & { data?: unknown };
    expect(body.orderType).toBe('WHOLESALE');
    expect(body.status).toBe('PENDING');
    expect(body.buyerId).toBe(BUYER_ID);
    expect(body.currency).toBe('NGN');
    expect(body.totalAmount).toBe(12_400);
    expect(body.items).toHaveLength(2);
    expect(body.items[1].discountPercentApplied).toBe(20);
    expect(body.data).toBeUndefined();
    expect(lastCreate).toEqual({
      buyerId: BUYER_ID,
      input: {
        sellerId: SELLER_ID,
        deliveryLga: 'Eket',
        paymentMethod: 'PAY_ON_DELIVERY',
        items: [
          { batchId: BATCH_ID, quantity: 2 },
          { batchId: SECOND_BATCH_ID, quantity: 3 },
        ],
        acknowledgeTransitRisk: false,
      },
    });
  });

  test('POST /api/v1/orders/wholesale enforces DISTRIBUTOR role and authentication', async () => {
    const payload = wholesaleBody();

    activeUser = makeUser('FARMER');
    const farmer = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(farmer.status).toBe(403);
    expect(((await farmer.json()) as Record<string, unknown>).error).toBe('Forbidden');

    activeUser = makeUser('CUSTOMER');
    const customer = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(customer.status).toBe(403);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as Record<string, unknown>).error).toBe('Unauthorized');
    expect(lastCreate).toBeUndefined();
  });

  test('POST /api/v1/orders/wholesale rejects invalid payloads with raw JSON 400', async () => {
    const invalidLga = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ deliveryLga: 'Lagos' }),
    });
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(lgaBody.statusCode).toBe(400);
    expect(lgaBody.error).toBe('Bad Request');
    expect(lgaBody.issues?.[0].path).toBe('deliveryLga');

    const emptyItems = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ items: [] }),
    });
    expect(emptyItems.status).toBe(400);
    const emptyBody = (await emptyItems.json()) as { issues?: Array<{ path: string }> };
    expect(emptyBody.issues?.[0].path).toBe('items');

    const duplicateBatch = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({
        items: [
          { batchId: BATCH_ID, quantity: 1 },
          { batchId: BATCH_ID, quantity: 2 },
        ],
      }),
    });
    expect(duplicateBatch.status).toBe(400);

    const zeroQuantity = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ items: [{ batchId: BATCH_ID, quantity: 0 }] }),
    });
    expect(zeroQuantity.status).toBe(400);
    const quantityBody = (await zeroQuantity.json()) as { issues?: Array<{ path: string }> };
    expect(quantityBody.issues?.[0].path).toContain('quantity');

    const extraField = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ orderType: 'RETAIL' }),
    });
    expect(extraField.status).toBe(400);

    expect(lastCreate).toBeUndefined();
  });

  test('POST /api/v1/orders/wholesale returns raw JSON 404 for unknown seller or batch', async () => {
    const missingSeller = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ sellerId: MISSING_SELLER_ID }),
    });
    expect(missingSeller.status).toBe(404);
    const sellerBody = (await missingSeller.json()) as Record<string, unknown>;
    expect(sellerBody.message).toBe('Seller not found');
    expect(sellerBody.data).toBeUndefined();

    const missingBatch = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ items: [{ batchId: MISSING_BATCH_ID, quantity: 1 }] }),
    });
    expect(missingBatch.status).toBe(404);
    const batchBody = (await missingBatch.json()) as Record<string, unknown>;
    expect(batchBody.message).toContain('not found');
  });

  test('POST /api/v1/orders/wholesale returns raw JSON 409 for expired stock', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: authHeaders(),
      body: wholesaleBody({ items: [{ batchId: EXPIRED_BATCH_ID, quantity: 1 }] }),
    });
    expect(response.status).toBe(409);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.statusCode).toBe(409);
    expect(body.error).toBe('Conflict');
    expect(body.message).toContain('has expired');
  });

  test('POST /api/v1/orders/retail creates a raw JSON PENDING retail order', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const response = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody(),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as OrderResponse & { data?: unknown };
    expect(body.orderType).toBe('RETAIL');
    expect(body.status).toBe('PENDING');
    expect(body.buyerId).toBe(CUSTOMER_ID);
    expect(body.sellerId).toBe(DISTRIBUTOR_ID);
    expect(body.paymentMethod).toBe('MOCK_PAID');
    expect(body.currency).toBe('NGN');
    expect(body.deliveryLga).toBe('Abak');
    expect(body.totalAmount).toBe(12_400);
    expect(body.items).toHaveLength(2);
    expect(body.data).toBeUndefined();
    expect(lastRetailCreate).toEqual({
      buyerId: CUSTOMER_ID,
      input: {
        sellerId: DISTRIBUTOR_ID,
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        items: [
          { batchId: BATCH_ID, quantity: 1 },
          { batchId: SECOND_BATCH_ID, quantity: 2 },
        ],
        acknowledgeTransitRisk: false,
      },
    });
  });

  test('POST /api/v1/orders/retail accepts both mock checkout payment methods', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const response = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ paymentMethod: 'PAY_ON_DELIVERY' }),
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as OrderResponse;
    expect(body.paymentMethod).toBe('PAY_ON_DELIVERY');
    expect(lastRetailCreate?.input.paymentMethod).toBe('PAY_ON_DELIVERY');
  });

  test('POST /api/v1/orders/retail enforces CUSTOMER role and authentication', async () => {
    const payload = retailBody();

    activeUser = makeUser('DISTRIBUTOR', BUYER_ID);
    const distributor = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(distributor.status).toBe(403);
    expect(((await distributor.json()) as Record<string, unknown>).error).toBe('Forbidden');

    activeUser = makeUser('FARMER');
    const farmer = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(farmer.status).toBe(403);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as Record<string, unknown>).error).toBe('Unauthorized');
    expect(lastRetailCreate).toBeUndefined();
  });

  test('POST /api/v1/orders/retail rejects invalid payloads with raw JSON 400', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);

    const missingPayment = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        sellerId: DISTRIBUTOR_ID,
        deliveryLga: 'Abak',
        items: [{ batchId: BATCH_ID, quantity: 1 }],
      }),
    });
    expect(missingPayment.status).toBe(400);
    const paymentBody = (await missingPayment.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(paymentBody.statusCode).toBe(400);
    expect(paymentBody.error).toBe('Bad Request');
    expect(paymentBody.issues?.[0].path).toContain('paymentMethod');

    const invalidPayment = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ paymentMethod: 'BANK_TRANSFER' }),
    });
    expect(invalidPayment.status).toBe(400);

    const invalidLga = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ deliveryLga: 'Lagos' }),
    });
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as { issues?: Array<{ path: string }> };
    expect(lgaBody.issues?.[0].path).toBe('deliveryLga');

    const emptyItems = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ items: [] }),
    });
    expect(emptyItems.status).toBe(400);

    const duplicateBatch = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({
        items: [
          { batchId: BATCH_ID, quantity: 1 },
          { batchId: BATCH_ID, quantity: 2 },
        ],
      }),
    });
    expect(duplicateBatch.status).toBe(400);

    const zeroQuantity = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ items: [{ batchId: BATCH_ID, quantity: 0 }] }),
    });
    expect(zeroQuantity.status).toBe(400);

    const extraField = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ orderType: 'WHOLESALE' }),
    });
    expect(extraField.status).toBe(400);

    expect(lastRetailCreate).toBeUndefined();
  });

  test('POST /api/v1/orders/retail returns raw JSON 404 and 409 for service errors', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);

    const missingSeller = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ sellerId: MISSING_SELLER_ID }),
    });
    expect(missingSeller.status).toBe(404);
    const sellerBody = (await missingSeller.json()) as Record<string, unknown>;
    expect(sellerBody.message).toBe('Seller not found');
    expect(sellerBody.data).toBeUndefined();

    const missingBatch = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ items: [{ batchId: MISSING_BATCH_ID, quantity: 1 }] }),
    });
    expect(missingBatch.status).toBe(404);

    const expired = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: authHeaders(),
      body: retailBody({ items: [{ batchId: EXPIRED_BATCH_ID, quantity: 1 }] }),
    });
    expect(expired.status).toBe(409);
    const expiredBody = (await expired.json()) as Record<string, unknown>;
    expect(expiredBody.statusCode).toBe(409);
    expect(expiredBody.error).toBe('Conflict');
    expect(expiredBody.message).toContain('has expired');
  });

  test('POST /api/v1/orders/retail/route recommends verified distributors for CUSTOMERs', async () => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const response = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Abak',
      }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as RetailRoutePlan & { data?: unknown };
    expect(body.productId).toBe(PRODUCT_ID);
    expect(body.deliveryLga).toBe('Abak');
    expect(body.estimatedTotalNgn).toBe(4000);
    expect(body.estimatedTotalKobo).toBe(400_000);
    expect(body.currency).toBe('NGN');
    expect(body.recommendedDistributors).toHaveLength(1);
    expect(body.recommendedDistributors[0].userId).toBe(DISTRIBUTOR_ID);
    expect(body.recommendedDistributors[0].batches[0].transitAssessment.transitWarning).toBe(
      'NONE',
    );
    expect(body.data).toBeUndefined();
    expect(lastRetailRoute).toEqual({
      productId: PRODUCT_ID,
      quantity: 2,
      deliveryLga: 'Abak',
    });
  });

  test('POST /api/v1/orders/retail/route enforces CUSTOMER role, authentication and payload validation', async () => {
    const payload = JSON.stringify({
      productId: PRODUCT_ID,
      quantity: 2,
      deliveryLga: 'Abak',
    });

    activeUser = makeUser('DISTRIBUTOR', BUYER_ID);
    const distributor = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(distributor.status).toBe(403);
    expect(((await distributor.json()) as Record<string, unknown>).error).toBe('Forbidden');

    activeUser = makeUser('FARMER');
    const farmer = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: payload,
    });
    expect(farmer.status).toBe(403);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as Record<string, unknown>).error).toBe('Unauthorized');

    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const invalidLga = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ productId: PRODUCT_ID, quantity: 2, deliveryLga: 'Lagos' }),
    });
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as { issues?: Array<{ path: string }> };
    expect(lgaBody.issues?.[0].path).toBe('deliveryLga');

    const badQuantity = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ productId: PRODUCT_ID, quantity: 1.5, deliveryLga: 'Abak' }),
    });
    expect(badQuantity.status).toBe(400);

    const extraField = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Abak',
        sellerId: DISTRIBUTOR_ID,
      }),
    });
    expect(extraField.status).toBe(400);

    expect(lastRetailRoute).toBeUndefined();
  });

  test('PATCH /api/v1/orders/:id/status updates status with raw JSON response', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'DELIVERED' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as OrderResponse & { data?: unknown };
    expect(body.status).toBe('DELIVERED');
    expect(body.currency).toBe('NGN');
    expect(body.totalAmount).toBe(12_400);
    expect(body.items).toHaveLength(2);
    expect(body.data).toBeUndefined();
    expect(lastStatusUpdate).toEqual({
      orderId: ORDER_ID,
      actorId: BUYER_ID,
      status: 'DELIVERED',
    });
  });

  test('PATCH /api/v1/orders/:id/status enforces authentication and lets all order participant roles through to ownership checks', async () => {
    const payload = JSON.stringify({ status: 'CANCELLED' });

    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    const customer = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: payload,
    });
    expect(customer.status).toBe(200);
    expect(lastStatusUpdate).toEqual({
      orderId: ORDER_ID,
      actorId: CUSTOMER_ID,
      status: 'CANCELLED',
    });
    lastStatusUpdate = undefined;

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as Record<string, unknown>).error).toBe('Unauthorized');
    expect(lastStatusUpdate).toBeUndefined();
  });

  test('PATCH /api/v1/orders/:id/status forwards an optional timeline note', async () => {
    activeUser = makeUser('FARMER', SELLER_ID);
    const response = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CONFIRMED', note: '  Farmer confirmed harvest  ' }),
    });

    expect(response.status).toBe(200);
    expect(lastStatusUpdate).toEqual({
      orderId: ORDER_ID,
      actorId: SELLER_ID,
      status: 'CONFIRMED',
      note: 'Farmer confirmed harvest',
    });
  });

  test('PATCH /api/v1/orders/:id/status rejects invalid payloads and ids with raw JSON 400', async () => {
    const invalidStatus = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'PENDING' }),
    });
    expect(invalidStatus.status).toBe(400);
    const statusBody = (await invalidStatus.json()) as {
      statusCode: number;
      error: string;
      issues?: Array<{ path: string }>;
    };
    expect(statusBody.statusCode).toBe(400);
    expect(statusBody.error).toBe('Bad Request');
    expect(statusBody.issues?.[0].path).toContain('status');

    const emptyNote = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CONFIRMED', note: '   ' }),
    });
    expect(emptyNote.status).toBe(400);

    const extraField = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CONFIRMED', reason: 'x' }),
    });
    expect(extraField.status).toBe(400);

    const badId = await fetch(`${baseUrl}/api/v1/orders/not-a-uuid/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    expect(badId.status).toBe(400);
    const idBody = (await badId.json()) as { issues?: Array<{ path: string }> };
    expect(idBody.issues?.[0].path).toBe('id');
    expect(lastStatusUpdate).toBeUndefined();
  });

  test('PATCH /api/v1/orders/:id/status returns raw JSON 404 and 409 for service errors', async () => {
    const missing = await fetch(`${baseUrl}/api/v1/orders/${MISSING_ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect(missing.status).toBe(404);
    const missingBody = (await missing.json()) as Record<string, unknown>;
    expect(missingBody.message).toBe('Order not found');
    expect(missingBody.data).toBeUndefined();

    const invalidTransition = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/status`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    expect(invalidTransition.status).toBe(409);
    const conflictBody = (await invalidTransition.json()) as Record<string, unknown>;
    expect(conflictBody.statusCode).toBe(409);
    expect(conflictBody.error).toBe('Conflict');
    expect(conflictBody.message).toContain('Cannot transition');
  });

  test('Swagger docs document the wholesale order route and LGA enum', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(document.paths['/api/v1/orders/wholesale']?.post).toBeDefined();
    expect(document.paths['/api/v1/orders/retail']?.post).toBeDefined();
    expect(document.paths['/api/v1/orders/retail/route']?.post).toBeDefined();
    expect(document.paths['/api/v1/orders/{id}/status']?.patch).toBeDefined();
    expect(document.paths['/api/v1/orders/{id}/tracking']?.get).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('Urue-Offong/Oruko');
    expect(serialized).toContain('PAY_ON_DELIVERY');
    expect(serialized).toContain('MOCK_PAID');
    expect(serialized).toContain('totalAmountKobo');
    expect(serialized).toContain('CONFIRMED');
    expect(serialized).toContain('DELIVERED');
    expect(serialized).toContain('CANCELLED');
    expect(serialized).toContain('CUSTOMER');
  });
});
