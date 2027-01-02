import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  BadRequestException,
  ConflictException,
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
import { CartController } from '../src/cart/cart.controller';
import type {
  AddCartItemInput,
  CheckoutCartInput,
  UpdateCartItemInput,
} from '../src/cart/cart.schemas';
import { CartService } from '../src/cart/cart.service';
import type {
  CartCheckoutResponse,
  CartItemResponse,
  CartPreviewResponse,
} from '../src/cart/cart.util';
import { RawJsonExceptionFilter } from '../src/common/errors/raw-json-exception.filter';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe';
import type { OrderResponse } from '../src/orders/orders.util';

const CUSTOMER_ID = 'seed-user-customer-abak';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const MISSING_BATCH_ID = '20000000-0000-4000-8000-000000000999';
const FARMER_BATCH_ID = '20000000-0000-4000-8000-000000000098';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';

function makeUser(role: PublicUser['role'], id = `user-${role.toLowerCase()}`): PublicUser {
  return {
    id,
    name: 'Akpan Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Abak',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

const CART_ITEM: CartItemResponse = {
  id: '50000000-0000-4000-8000-000000000001',
  batchId: BATCH_ID,
  productId: PRODUCT_ID,
  productName: 'Afang',
  productLocalName: 'Afang',
  productCategory: 'Leafy Vegetables',
  productImageUrl: '/images/products/afang.jpg',
  distributorId: DISTRIBUTOR_ID,
  distributorName: 'Idongesit Effiong',
  businessName: 'Eket Fresh Depot',
  lga: 'Eket',
  unit: 'bundle',
  quantity: 2,
  quantityAvailable: 10,
  unitPriceKobo: 250_000,
  unitPrice: 2500,
  effectiveUnitPriceKobo: 200_000,
  effectiveUnitPrice: 2000,
  discountPercent: 20,
  hoursLeft: 12,
  freshnessStatus: 'EXPIRING_SOON',
  freshnessScore: 62,
  spoilageRisk: 'MEDIUM',
  dispatchPriority: 'PRIORITY',
  isBuyable: true,
  isValid: true,
  lineTotalKobo: 400_000,
  lineTotal: 4000,
  currency: 'NGN',
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-21T12:00:00.000Z'),
  flags: {
    expired: false,
    flagged: false,
    unverifiedDistributor: false,
    outOfStock: false,
    insufficientStock: false,
  },
  issues: [],
};

const CART_PREVIEW: CartPreviewResponse = {
  items: [CART_ITEM],
  groups: [
    {
      distributorId: DISTRIBUTOR_ID,
      distributorName: 'Idongesit Effiong',
      businessName: 'Eket Fresh Depot',
      lga: 'Eket',
      verificationStatus: 'VERIFIED',
      isVerified: true,
      items: [CART_ITEM],
      itemCount: 1,
      totalQuantity: 2,
      subtotalKobo: 400_000,
      subtotal: 4000,
      currency: 'NGN',
      canCheckout: true,
    },
  ],
  itemCount: 1,
  totalQuantity: 2,
  subtotalKobo: 400_000,
  subtotal: 4000,
  currency: 'NGN',
  hasIssues: false,
  canCheckout: true,
};

const EMPTY_CART_PREVIEW: CartPreviewResponse = {
  items: [],
  groups: [],
  itemCount: 0,
  totalQuantity: 0,
  subtotalKobo: 0,
  subtotal: 0,
  currency: 'NGN',
  hasIssues: false,
  canCheckout: false,
};

const ORDER_FIXTURE: OrderResponse = {
  id: ORDER_ID,
  orderType: 'RETAIL',
  buyerId: CUSTOMER_ID,
  sellerId: DISTRIBUTOR_ID,
  status: 'PENDING',
  paymentMethod: 'MOCK_PAID',
  currency: 'NGN',
  totalAmountKobo: 400_000,
  totalAmount: 4000,
  deliveryLga: 'Abak',
  createdAt: new Date('2026-12-21T00:00:00.000Z'),
  updatedAt: new Date('2026-12-21T00:00:00.000Z'),
  items: [
    {
      id: '40000000-0000-4000-8000-000000000001',
      batchId: BATCH_ID,
      quantity: 2,
      unitPriceAtPurchaseKobo: 200_000,
      unitPriceAtPurchase: 2000,
      discountPercentApplied: 20,
      lineTotalKobo: 400_000,
      lineTotal: 4000,
    },
  ],
};

const CHECKOUT_RESPONSE: CartCheckoutResponse = {
  orders: [ORDER_FIXTURE],
  orderCount: 1,
  totalAmountKobo: 400_000,
  totalAmount: 4000,
  currency: 'NGN',
  clearedItemCount: 1,
};

let activeUser: PublicUser | null = makeUser('CUSTOMER', CUSTOMER_ID);
let lastGet: string | undefined;
let lastAdd: { userId: string; input: AddCartItemInput } | undefined;
let lastUpdate: { userId: string; batchId: string; input: UpdateCartItemInput } | undefined;
let lastRemove: { userId: string; batchId: string } | undefined;
let lastClear: string | undefined;
let lastCheckout: { userId: string; input: CheckoutCartInput } | undefined;

const fakeCartService = {
  async getCart(userId: string): Promise<CartPreviewResponse> {
    lastGet = userId;
    return CART_PREVIEW;
  },
  async addItem(userId: string, input: AddCartItemInput): Promise<CartPreviewResponse> {
    lastAdd = { userId, input };
    if (input.batchId === MISSING_BATCH_ID) {
      throw new NotFoundException('Batch not found');
    }
    if (input.batchId === FARMER_BATCH_ID) {
      throw new BadRequestException('Cart items must reference distributor retail batches');
    }
    return CART_PREVIEW;
  },
  async updateItem(
    userId: string,
    batchId: string,
    input: UpdateCartItemInput,
  ): Promise<CartPreviewResponse> {
    lastUpdate = { userId, batchId, input };
    if (batchId === MISSING_BATCH_ID) {
      throw new NotFoundException('Cart item not found');
    }
    return CART_PREVIEW;
  },
  async removeItem(userId: string, batchId: string): Promise<CartPreviewResponse> {
    lastRemove = { userId, batchId };
    if (batchId === MISSING_BATCH_ID) {
      throw new NotFoundException('Cart item not found');
    }
    return CART_PREVIEW;
  },
  async clearCart(userId: string): Promise<CartPreviewResponse> {
    lastClear = userId;
    return EMPTY_CART_PREVIEW;
  },
  async checkout(userId: string, input: CheckoutCartInput): Promise<CartCheckoutResponse> {
    lastCheckout = { userId, input };
    if (input.distributorId === 'empty-cart') {
      throw new BadRequestException('Cart is empty');
    }
    if (input.distributorId === 'expired-batch') {
      throw new ConflictException(`Batch ${BATCH_ID} has expired`);
    }
    if (input.distributorId === 'unverified-distributor') {
      throw new ForbiddenException('Retail orders require a VERIFIED distributor seller');
    }
    return CHECKOUT_RESPONSE;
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
    throw new Error('not used in cart integration test');
  },
};

@Module({
  controllers: [CartController],
  providers: [
    { provide: CartService, useValue: fakeCartService },
    { provide: AuthService, useValue: fakeAuthService },
    AuthGuard,
    RolesGuard,
    { provide: APP_PIPE, useValue: new ZodValidationPipe() },
    { provide: APP_FILTER, useClass: RawJsonExceptionFilter },
  ],
})
class CartTestModule {}

describe('Cart HTTP API', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(CartTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    activeUser = makeUser('CUSTOMER', CUSTOMER_ID);
    lastGet = undefined;
    lastAdd = undefined;
    lastUpdate = undefined;
    lastRemove = undefined;
    lastClear = undefined;
    lastCheckout = undefined;
  });

  afterAll(async () => {
    await app.close();
  });

  function authHeaders(): Record<string, string> {
    return { 'content-type': 'application/json', cookie: 'session=customer' };
  }

  test('GET /api/v1/cart returns raw JSON preview for the authenticated CUSTOMER', async () => {
    const response = await fetch(`${baseUrl}/api/v1/cart`, { headers: authHeaders() });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as CartPreviewResponse & { data?: unknown };
    expect(body.currency).toBe('NGN');
    expect(body.itemCount).toBe(1);
    expect(body.subtotal).toBe(4000);
    expect(body.groups[0].distributorId).toBe(DISTRIBUTOR_ID);
    expect(body.items[0].effectiveUnitPrice).toBe(2000);
    expect(body.data).toBeUndefined();
    expect(lastGet).toBe(CUSTOMER_ID);
  });

  test('all cart endpoints enforce CUSTOMER role and authentication', async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/v1/cart' },
      { method: 'POST', path: '/api/v1/cart/items', body: { batchId: BATCH_ID, quantity: 1 } },
      { method: 'PATCH', path: `/api/v1/cart/items/${BATCH_ID}`, body: { quantity: 1 } },
      { method: 'DELETE', path: `/api/v1/cart/items/${BATCH_ID}` },
      { method: 'DELETE', path: '/api/v1/cart' },
      {
        method: 'POST',
        path: '/api/v1/cart/checkout',
        body: { deliveryLga: 'Abak', paymentMethod: 'MOCK_PAID' },
      },
    ];

    for (const request of requests) {
      activeUser = makeUser('FARMER');
      const farmer = await fetch(`${baseUrl}${request.path}`, {
        method: request.method,
        headers: authHeaders(),
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      expect(farmer.status).toBe(403);

      activeUser = makeUser('DISTRIBUTOR');
      const distributor = await fetch(`${baseUrl}${request.path}`, {
        method: request.method,
        headers: authHeaders(),
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      expect(distributor.status).toBe(403);

      activeUser = null;
      const anonymous = await fetch(`${baseUrl}${request.path}`, {
        method: request.method,
        headers: { 'content-type': 'application/json' },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      expect(anonymous.status).toBe(401);
    }

    expect(lastGet).toBeUndefined();
    expect(lastAdd).toBeUndefined();
    expect(lastUpdate).toBeUndefined();
    expect(lastRemove).toBeUndefined();
    expect(lastClear).toBeUndefined();
    expect(lastCheckout).toBeUndefined();
  });

  test('POST /api/v1/cart/items adds an item and validates payload', async () => {
    const response = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: BATCH_ID, quantity: 2 }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as CartPreviewResponse;
    expect(body.currency).toBe('NGN');
    expect(lastAdd).toEqual({
      userId: CUSTOMER_ID,
      input: { batchId: BATCH_ID, quantity: 2 },
    });

    const badUuid = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: 'not-a-uuid', quantity: 2 }),
    });
    expect(badUuid.status).toBe(400);

    const badQuantity = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: BATCH_ID, quantity: 0 }),
    });
    expect(badQuantity.status).toBe(400);
    const quantityBody = (await badQuantity.json()) as { issues?: Array<{ path: string }> };
    expect(quantityBody.issues?.[0].path).toContain('quantity');

    const extraField = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: BATCH_ID, quantity: 1, price: 1 }),
    });
    expect(extraField.status).toBe(400);

    const missing = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: MISSING_BATCH_ID, quantity: 1 }),
    });
    expect(missing.status).toBe(404);

    const farmerBatch = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ batchId: FARMER_BATCH_ID, quantity: 1 }),
    });
    expect(farmerBatch.status).toBe(400);
  });

  test('PATCH and DELETE cart item endpoints validate and return raw previews', async () => {
    const patch = await fetch(`${baseUrl}/api/v1/cart/items/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantity: 3 }),
    });
    expect(patch.status).toBe(200);
    expect((await patch.json()) as CartPreviewResponse).toMatchObject({ currency: 'NGN' });
    expect(lastUpdate).toEqual({
      userId: CUSTOMER_ID,
      batchId: BATCH_ID,
      input: { quantity: 3 },
    });

    const badParam = await fetch(`${baseUrl}/api/v1/cart/items/not-a-uuid`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantity: 3 }),
    });
    expect(badParam.status).toBe(400);

    const badQuantity = await fetch(`${baseUrl}/api/v1/cart/items/${BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantity: -1 }),
    });
    expect(badQuantity.status).toBe(400);

    const missingPatch = await fetch(`${baseUrl}/api/v1/cart/items/${MISSING_BATCH_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ quantity: 2 }),
    });
    expect(missingPatch.status).toBe(404);

    const remove = await fetch(`${baseUrl}/api/v1/cart/items/${BATCH_ID}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(remove.status).toBe(200);
    expect(lastRemove).toEqual({ userId: CUSTOMER_ID, batchId: BATCH_ID });

    const missingRemove = await fetch(`${baseUrl}/api/v1/cart/items/${MISSING_BATCH_ID}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(missingRemove.status).toBe(404);

    const clear = await fetch(`${baseUrl}/api/v1/cart`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    expect(clear.status).toBe(200);
    const cleared = (await clear.json()) as CartPreviewResponse;
    expect(cleared.items).toEqual([]);
    expect(cleared.canCheckout).toBe(false);
    expect(lastClear).toBe(CUSTOMER_ID);
  });

  test('POST /api/v1/cart/checkout validates payload and maps service errors', async () => {
    const response = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ deliveryLga: 'Abak', paymentMethod: 'MOCK_PAID' }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as CartCheckoutResponse & { data?: unknown };
    expect(body.orderCount).toBe(1);
    expect(body.orders[0].orderType).toBe('RETAIL');
    expect(body.currency).toBe('NGN');
    expect(body.totalAmount).toBe(4000);
    expect(body.data).toBeUndefined();
    expect(lastCheckout).toEqual({
      userId: CUSTOMER_ID,
      input: {
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        acknowledgeTransitRisk: false,
      },
    });

    const invalidLga = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ deliveryLga: 'Lagos', paymentMethod: 'MOCK_PAID' }),
    });
    expect(invalidLga.status).toBe(400);
    const lgaBody = (await invalidLga.json()) as { issues?: Array<{ path: string }> };
    expect(lgaBody.issues?.[0].path).toBe('deliveryLga');

    const invalidPayment = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ deliveryLga: 'Abak', paymentMethod: 'CARD' }),
    });
    expect(invalidPayment.status).toBe(400);

    const extraField = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        total: 1,
      }),
    });
    expect(extraField.status).toBe(400);

    const emptyCart = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        distributorId: 'empty-cart',
      }),
    });
    expect(emptyCart.status).toBe(400);

    const expired = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        distributorId: 'expired-batch',
      }),
    });
    expect(expired.status).toBe(409);
    const expiredBody = (await expired.json()) as Record<string, unknown>;
    expect(expiredBody.error).toBe('Conflict');
    expect(expiredBody.message).toContain('expired');

    const unverified = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        distributorId: 'unverified-distributor',
      }),
    });
    expect(unverified.status).toBe(403);
  });

  test('Swagger docs document cart routes and schemas', async () => {
    const response = await fetch(`${baseUrl}/api/v1/docs-json`);
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    expect(document.paths['/api/v1/cart']?.get).toBeDefined();
    expect(document.paths['/api/v1/cart']?.delete).toBeDefined();
    expect(document.paths['/api/v1/cart/items']?.post).toBeDefined();
    expect(document.paths['/api/v1/cart/items/{batchId}']?.patch).toBeDefined();
    expect(document.paths['/api/v1/cart/items/{batchId}']?.delete).toBeDefined();
    expect(document.paths['/api/v1/cart/checkout']?.post).toBeDefined();
    const serialized = JSON.stringify(document);
    expect(serialized).toContain('Urue-Offong/Oruko');
    expect(serialized).toContain('UNVERIFIED_DISTRIBUTOR');
    expect(serialized).toContain('subtotalKobo');
  });
});
