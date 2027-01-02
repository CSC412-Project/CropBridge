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
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import type { ListOrdersQuery } from '../src/orders/order.schemas';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersService } from '../src/orders/orders.service';
import type { OrderResponse, OrderTrackingResponse } from '../src/orders/orders.util';

const SELLER_ID = 'seed-user-farmer-uyo';
const BUYER_ID = 'seed-user-distributor-eket';
const CUSTOMER_ID = 'seed-user-customer-abak';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const OTHER_FARMER_ID = 'seed-user-farmer-ikot-ekpene';
const ADMIN_ID = 'seed-user-admin-uyo';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';
const MISSING_ORDER_ID = '30000000-0000-4000-8000-000000000999';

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

const WHOLESALE_ORDER: OrderResponse = {
  id: ORDER_ID,
  orderType: 'WHOLESALE',
  buyerId: BUYER_ID,
  sellerId: SELLER_ID,
  status: 'PENDING',
  paymentMethod: null,
  currency: 'NGN',
  totalAmountKobo: 500_000,
  totalAmount: 5000,
  deliveryLga: 'Eket',
  createdAt: new Date('2026-12-21T00:00:00.000Z'),
  updatedAt: new Date('2026-12-21T00:00:00.000Z'),
  items: [
    {
      id: '40000000-0000-4000-8000-000000000001',
      batchId: '20000000-0000-4000-8000-000000000001',
      quantity: 2,
      unitPriceAtPurchaseKobo: 250_000,
      unitPriceAtPurchase: 2500,
      discountPercentApplied: 0,
      lineTotalKobo: 500_000,
      lineTotal: 5000,
    },
  ],
};

const RETAIL_ORDER: OrderResponse = {
  ...WHOLESALE_ORDER,
  id: '30000000-0000-4000-8000-000000000002',
  orderType: 'RETAIL',
  buyerId: CUSTOMER_ID,
  sellerId: DISTRIBUTOR_ID,
  status: 'DELIVERED',
  paymentMethod: 'MOCK_PAID',
  deliveryLga: 'Abak',
};

const TRACKING_FIXTURE: OrderTrackingResponse = {
  orderId: ORDER_ID,
  orderType: 'WHOLESALE',
  status: 'CONFIRMED',
  deliveryLga: 'Eket',
  estimatedTransitHours: 1,
  events: [
    {
      id: '60000000-0000-4000-8000-000000000001',
      orderId: ORDER_ID,
      fromStatus: null,
      toStatus: 'PENDING',
      actorId: BUYER_ID,
      actorRole: 'DISTRIBUTOR',
      note: null,
      createdAt: new Date('2026-12-21T00:00:00.000Z'),
    },
    {
      id: '60000000-0000-4000-8000-000000000002',
      orderId: ORDER_ID,
      fromStatus: 'PENDING',
      toStatus: 'CONFIRMED',
      actorId: SELLER_ID,
      actorRole: 'FARMER',
      note: 'Harvest packed for pickup',
      createdAt: new Date('2026-12-21T01:00:00.000Z'),
    },
  ],
};

let activeUser: PublicUser | null = makeUser('DISTRIBUTOR', BUYER_ID);
let lastList: { actorId: string; query: ListOrdersQuery } | undefined;
let lastGet: { orderId: string; actorId: string } | undefined;
let lastTracking: { orderId: string; actorId: string } | undefined;

const fakeOrdersService = {
  async createWholesale(): Promise<OrderResponse> {
    throw new Error('not used in order queries integration test');
  },
  async createRetail(): Promise<OrderResponse> {
    throw new Error('not used in order queries integration test');
  },
  async updateStatus(): Promise<OrderResponse> {
    throw new Error('not used in order queries integration test');
  },
  async listOrders(actorId: string, query: ListOrdersQuery = {}): Promise<OrderResponse[]> {
    lastList = { actorId, query };
    if (query.orderType === 'RETAIL') {
      return actorId === CUSTOMER_ID || actorId === DISTRIBUTOR_ID ? [RETAIL_ORDER] : [];
    }
    if (actorId === SELLER_ID || actorId === BUYER_ID) {
      return [WHOLESALE_ORDER];
    }
    if (actorId === CUSTOMER_ID || actorId === DISTRIBUTOR_ID) {
      return [RETAIL_ORDER];
    }
    return [];
  },
  async getOrderTracking(orderId: string, actorId: string): Promise<OrderTrackingResponse> {
    lastTracking = { orderId, actorId };
    if (orderId === MISSING_ORDER_ID) {
      throw new NotFoundException('Order not found');
    }
    if (actorId !== SELLER_ID && actorId !== BUYER_ID && actorId !== ADMIN_ID) {
      throw new ForbiddenException(
        'Only the order buyer, seller or an ADMIN may view order tracking',
      );
    }
    return TRACKING_FIXTURE;
  },
  async getOrder(orderId: string, actorId: string): Promise<OrderResponse> {
    lastGet = { orderId, actorId };
    if (orderId === MISSING_ORDER_ID) {
      throw new NotFoundException('Order not found');
    }
    const order =
      orderId === RETAIL_ORDER.id
        ? RETAIL_ORDER
        : orderId === WHOLESALE_ORDER.id
          ? WHOLESALE_ORDER
          : undefined;
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (actorId !== order.buyerId && actorId !== order.sellerId) {
      throw new ForbiddenException('Only the order buyer or seller may view this order');
    }
    return order;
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
    throw new Error('not used in order queries integration test');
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
class OrderQueriesTestModule {}

describe('Order queries HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(OrderQueriesTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('DISTRIBUTOR', BUYER_ID);
    lastList = undefined;
    lastGet = undefined;
    lastTracking = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  test('GET /api/v1/orders lists the caller orders as raw JSON with NGN totals', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders`, {
      headers: { cookie: 'session=distributor' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as Array<OrderResponse & { data?: unknown }>;
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(1);
    expect(body[0]?.id).toBe(ORDER_ID);
    expect(body[0]?.orderType).toBe('WHOLESALE');
    expect(body[0]?.currency).toBe('NGN');
    expect(body[0]?.totalAmount).toBe(5000);
    expect(body[0]?.items).toHaveLength(1);
    expect(body[0]?.data).toBeUndefined();
    expect(lastList).toEqual({ actorId: BUYER_ID, query: {} });
  });

  test('GET /api/v1/orders forwards validated orderType and status filters', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders?orderType=RETAIL&status=DELIVERED`, {
      headers: { cookie: 'session=distributor' },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as OrderResponse[];
    expect(body[0]?.id).toBe(RETAIL_ORDER.id);
    expect(lastList).toEqual({
      actorId: BUYER_ID,
      query: { orderType: 'RETAIL', status: 'DELIVERED' },
    });
  });

  test('GET /api/v1/orders returns an empty raw JSON array when nothing matches', async () => {
    activeUser = makeUser('FARMER', OTHER_FARMER_ID);
    const response = await fetch(`${baseUrl}/api/v1/orders`, {
      headers: { cookie: 'session=farmer' },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(lastList).toEqual({ actorId: OTHER_FARMER_ID, query: {} });
  });

  test('GET /api/v1/orders rejects invalid filters with raw JSON 400', async () => {
    const badType = await fetch(`${baseUrl}/api/v1/orders?orderType=FARM_DIRECT`, {
      headers: { cookie: 'session=distributor' },
    });
    expect(badType.status).toBe(400);
    const typeBody = (await badType.json()) as { statusCode: number; error: string };
    expect(typeBody.statusCode).toBe(400);
    expect(typeBody.error).toBe('Bad Request');

    const badStatus = await fetch(`${baseUrl}/api/v1/orders?status=REFUNDED`, {
      headers: { cookie: 'session=distributor' },
    });
    expect(badStatus.status).toBe(400);
    expect(lastList).toBeUndefined();
  });

  test('GET /api/v1/orders requires authentication', async () => {
    activeUser = null;
    const response = await fetch(`${baseUrl}/api/v1/orders`);
    expect(response.status).toBe(401);
    expect(((await response.json()) as Record<string, unknown>).error).toBe('Unauthorized');
    expect(lastList).toBeUndefined();
  });

  test('GET /api/v1/orders/:id returns one order to its buyer or seller', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}`, {
      headers: { cookie: 'session=distributor' },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as OrderResponse & { data?: unknown };
    expect(body.id).toBe(ORDER_ID);
    expect(body.totalAmount).toBe(5000);
    expect(body.items[0]?.lineTotal).toBe(5000);
    expect(body.data).toBeUndefined();
    expect(lastGet).toEqual({ orderId: ORDER_ID, actorId: BUYER_ID });

    activeUser = makeUser('FARMER', SELLER_ID);
    const sellerResponse = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}`, {
      headers: { cookie: 'session=farmer' },
    });
    expect(sellerResponse.status).toBe(200);
    expect(lastGet).toEqual({ orderId: ORDER_ID, actorId: SELLER_ID });
  });

  test('GET /api/v1/orders/:id returns raw JSON 403 for unrelated users and 404 when missing', async () => {
    activeUser = makeUser('FARMER', OTHER_FARMER_ID);
    const forbidden = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as Record<string, unknown>).error).toBe('Forbidden');

    const missing = await fetch(`${baseUrl}/api/v1/orders/${MISSING_ORDER_ID}`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(missing.status).toBe(404);
    const missingBody = (await missing.json()) as Record<string, unknown>;
    expect(missingBody.message).toBe('Order not found');

    const badId = await fetch(`${baseUrl}/api/v1/orders/not-a-uuid`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(badId.status).toBe(400);
    expect(lastGet).toEqual({ orderId: MISSING_ORDER_ID, actorId: OTHER_FARMER_ID });
  });

  test('GET /api/v1/orders/:id requires authentication', async () => {
    activeUser = null;
    const response = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}`);
    expect(response.status).toBe(401);
    expect(lastGet).toBeUndefined();
  });

  test('GET /api/v1/orders/:id/tracking returns the chronological timeline to participants and ADMIN', async () => {
    const response = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/tracking`, {
      headers: { cookie: 'session=distributor' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as OrderTrackingResponse & { data?: unknown };
    expect(body.orderId).toBe(ORDER_ID);
    expect(body.status).toBe('CONFIRMED');
    expect(body.deliveryLga).toBe('Eket');
    expect(body.estimatedTransitHours).toBe(1);
    expect(body.events).toHaveLength(2);
    expect(body.events.map((event) => event.toStatus)).toEqual(['PENDING', 'CONFIRMED']);
    expect(body.events[1].note).toBe('Harvest packed for pickup');
    expect(body.data).toBeUndefined();
    expect(lastTracking).toEqual({ orderId: ORDER_ID, actorId: BUYER_ID });

    activeUser = makeUser('ADMIN', ADMIN_ID);
    const adminResponse = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/tracking`, {
      headers: { cookie: 'session=admin' },
    });
    expect(adminResponse.status).toBe(200);
    expect(lastTracking).toEqual({ orderId: ORDER_ID, actorId: ADMIN_ID });
  });

  test('GET /api/v1/orders/:id/tracking rejects unrelated users, missing orders, bad ids and anonymous callers', async () => {
    activeUser = makeUser('FARMER', OTHER_FARMER_ID);
    const forbidden = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/tracking`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as Record<string, unknown>).error).toBe('Forbidden');

    const missing = await fetch(`${baseUrl}/api/v1/orders/${MISSING_ORDER_ID}/tracking`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as Record<string, unknown>).message).toBe('Order not found');

    const badId = await fetch(`${baseUrl}/api/v1/orders/not-a-uuid/tracking`, {
      headers: { cookie: 'session=other-farmer' },
    });
    expect(badId.status).toBe(400);

    activeUser = null;
    const anonymous = await fetch(`${baseUrl}/api/v1/orders/${ORDER_ID}/tracking`);
    expect(anonymous.status).toBe(401);
    expect(lastTracking).toEqual({ orderId: MISSING_ORDER_ID, actorId: OTHER_FARMER_ID });
  });
});
