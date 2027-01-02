import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { IncomingHttpHeaders } from 'node:http';
import {
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  type INestApplication,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AdminController } from '../../src/admin/admin.controller';
import { AdminService } from '../../src/admin/admin.service';
import { AlertsController } from '../../src/alerts/alerts.controller';
import { AlertsService } from '../../src/alerts/alerts.service';
import { configureApp } from '../../src/app.setup';
import { AuthService } from '../../src/auth/auth.service';
import type { PublicUser } from '../../src/auth/auth.types';
import { AuthGuard } from '../../src/auth/guards/auth.guard';
import { RolesGuard } from '../../src/auth/guards/roles.guard';
import { BatchesController } from '../../src/batches/batches.controller';
import { BatchesService } from '../../src/batches/batches.service';
import { TemperatureLogsService } from '../../src/batches/temperature-logs.service';
import { CartController } from '../../src/cart/cart.controller';
import { CartService } from '../../src/cart/cart.service';
import { DistributorProfilesService } from '../../src/distributors/distributor-profiles.service';
import { VerifiedDistributorsController } from '../../src/distributors/verified-distributors.controller';
import { OrdersController } from '../../src/orders/orders.controller';
import { OrdersService } from '../../src/orders/orders.service';
import { ProcurementController } from '../../src/procurement/procurement.controller';
import { ProcurementService } from '../../src/procurement/procurement.service';
import { ProductsController } from '../../src/products/products.controller';
import { ProductsService } from '../../src/products/products.service';
import { SearchController } from '../../src/search/search.controller';
import { SearchService } from '../../src/search/search.service';

const adminId = 'e2e-admin';
const farmerId = 'e2e-farmer';
const distributorId = 'e2e-distributor';
const customerId = 'e2e-customer';
const productId = '10000000-0000-4000-8000-000000000010';
const sourceBatchId = '20000000-0000-4000-8000-000000000010';
const childBatchId = '20000000-0000-4000-8000-000000000011';
const expiredBatchId = '20000000-0000-4000-8000-000000000012';
const lastUnitBatchId = '20000000-0000-4000-8000-000000000013';
const harvestedAt = '2026-12-20T08:00:00.000Z';
const expiresAt = '2028-12-24T08:00:00.000Z';
const pickupWindowStart = '2026-12-21T08:00:00.000Z';
const pickupWindowEnd = '2026-12-22T18:00:00.000Z';

type TestRole = 'ADMIN' | 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER';

function userFor(role: TestRole): PublicUser {
  const id =
    role === 'ADMIN'
      ? adminId
      : role === 'FARMER'
        ? farmerId
        : role === 'DISTRIBUTOR'
          ? distributorId
          : customerId;
  return {
    id,
    name: `${role} E2E`,
    email: `${id}@cropbridge.test`,
    emailVerified: true,
    image: null,
    role,
    lga:
      role === 'FARMER'
        ? 'Uyo'
        : role === 'DISTRIBUTOR'
          ? 'Eket'
          : role === 'ADMIN'
            ? 'Uyo'
            : 'Abak',
    isSuspended: false,
    createdAt: new Date(harvestedAt),
    updatedAt: new Date(harvestedAt),
  };
}

const usersByRole: Record<TestRole, PublicUser> = {
  ADMIN: userFor('ADMIN'),
  FARMER: userFor('FARMER'),
  DISTRIBUTOR: userFor('DISTRIBUTOR'),
  CUSTOMER: userFor('CUSTOMER'),
};

const fakeAuth = {
  async getSession(headers: IncomingHttpHeaders) {
    const rawRole = headers['x-test-role'];
    const role = Array.isArray(rawRole) ? rawRole[0] : rawRole;
    if (role !== 'ADMIN' && role !== 'FARMER' && role !== 'DISTRIBUTOR' && role !== 'CUSTOMER') {
      return null;
    }
    const user = usersByRole[role];
    return {
      user,
      session: {
        id: `session-${user.id}`,
        userId: user.id,
        expiresAt: new Date('2029-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest() {},
};

let farmerVerified = true;
let distributorVerified = true;
let farmerStock = 10;
let lastUnitStock = 1;
let wholesaleStatus = 'PENDING';
let childCreated = false;
let childStorageNeeds = 'COOL_ROOM';
let cancelStock = 0;
let retailBatchExists = false;
let tempBreachCount = 0;
const auditEvents: Array<{ action: string; entityType: string; entityId: string }> = [];
const trackingEvents: Array<{ fromStatus: string | null; toStatus: string; note: string | null }> =
  [];
const cartLines = new Map<string, number>();

const fakeAdmin = {
  async getVerifications() {
    return [];
  },
  async verifyFarmer(userId: string, status: string, notes?: string) {
    farmerVerified = status === 'VERIFIED';
    auditEvents.push({
      action: 'FARMER_VERIFICATION_UPDATED',
      entityType: 'farmer_profile',
      entityId: userId,
    });
    return { userId, verificationStatus: status, verificationNotes: notes ?? null };
  },
  async verifyDistributor(userId: string, status: string, notes?: string) {
    distributorVerified = status === 'VERIFIED';
    auditEvents.push({
      action: 'DISTRIBUTOR_VERIFICATION_UPDATED',
      entityType: 'distributor_profile',
      entityId: userId,
    });
    return { userId, verificationStatus: status, verificationNotes: notes ?? null };
  },
  async suspendUser(userId: string, body: { suspended: boolean }) {
    return { userId, isSuspended: body.suspended };
  },
  async flagBatch(batchId: string, body: { flagged: boolean }) {
    return { id: batchId, isFlagged: body.flagged };
  },
  async getAuditLogs() {
    return auditEvents;
  },
};

const fakeBatches = {
  async create(
    ownerId: string,
    input: {
      productId: string;
      unit: string;
      quantityAvailable: number;
      unitPrice: number;
      harvestedAt?: Date;
      expiresAt?: Date;
      lga: string;
      storageNeeds?: string;
      pickupWindowStart?: Date;
      pickupWindowEnd?: Date;
    },
  ) {
    if (!farmerVerified) {
      throw new ForbiddenException('Farmer account must be verified before listing batches');
    }
    childStorageNeeds = input.storageNeeds ?? 'AMBIENT';
    return {
      id: sourceBatchId,
      productId: input.productId,
      ownerId,
      sourceBatchId: null,
      lga: input.lga,
      unit: input.unit,
      quantityAvailable: input.quantityAvailable,
      unitPrice: input.unitPrice,
      storageNeeds: input.storageNeeds ?? 'AMBIENT',
      pickupWindowStart: input.pickupWindowStart ?? null,
      pickupWindowEnd: input.pickupWindowEnd ?? null,
      harvestedAt: input.harvestedAt ?? new Date(harvestedAt),
      expiresAt: input.expiresAt ?? new Date(expiresAt),
      freshnessStatus: 'FRESH',
      isBuyable: true,
    };
  },
  async getById(id: string) {
    if (id === expiredBatchId) throw new ConflictException('Batch has expired');
    return {
      id,
      productId,
      ownerId: id === childBatchId ? distributorId : farmerId,
      sourceBatchId: id === childBatchId ? sourceBatchId : null,
      lga: id === childBatchId ? 'Eket' : 'Uyo',
      unit: 'basket',
      quantityAvailable: id === lastUnitBatchId ? lastUnitStock : farmerStock,
      unitPrice: 1000,
      storageNeeds: childStorageNeeds,
      harvestedAt: new Date(harvestedAt),
      expiresAt: new Date(expiresAt),
      freshnessStatus: 'FRESH',
      isBuyable: true,
    };
  },
};

const fakeTemperatureLogs = {
  async create(
    batchId: string,
    _actor: { id: string; role: string },
    input: { recordedTempC: number; storageCondition: string; note?: string },
  ) {
    const temperatureBreach = input.storageCondition === 'COOL_ROOM' && input.recordedTempC > 15;
    if (temperatureBreach) {
      tempBreachCount += 1;
      auditEvents.push({
        action: 'TEMP_BREACH_LOGGED',
        entityType: 'batch',
        entityId: batchId,
      });
    }
    return {
      id: '40000000-0000-4000-8000-000000000001',
      batchId,
      recordedTempC: input.recordedTempC,
      storageCondition: input.storageCondition,
      temperatureBreach,
      note: input.note ?? null,
      recordedAt: new Date().toISOString(),
    };
  },
  async list(batchId: string) {
    return [
      {
        id: '40000000-0000-4000-8000-000000000001',
        batchId,
        recordedTempC: 24,
        storageCondition: 'COOL_ROOM',
        temperatureBreach: tempBreachCount > 0,
      },
    ];
  },
};

const fakeAlerts = {
  async listExpiring() {
    return {
      expiringSoonCount: 0,
      expiredCount: 0,
      temperatureBreachCount: tempBreachCount,
      expiringSoon: [],
      expired: [],
      breachedBatches:
        tempBreachCount > 0
          ? [{ id: sourceBatchId, productId, recentBreachCount: tempBreachCount }]
          : [],
    };
  },
};

const fakeProcurement = {
  async match(
    _actor: { id: string; lga: string },
    input: { productId: string; quantityNeeded: number },
  ) {
    const allocated = Math.min(input.quantityNeeded, farmerStock);
    return {
      requestedQuantity: input.quantityNeeded,
      allocatedQuantity: allocated,
      shortfallQuantity: input.quantityNeeded - allocated,
      isFullyMatched: allocated === input.quantityNeeded,
      estimatedTotalNgn: allocated * 1000,
      currency: 'NGN',
      allocations: [
        {
          batchId: sourceBatchId,
          farmerId,
          lga: 'Uyo',
          quantity: allocated,
          allocatedQuantity: allocated,
          effectiveUnitPrice: 1000,
        },
      ],
    };
  },
};

const fakeDistributorProfiles = {
  async listVerified(query: { lga?: string }) {
    if (!distributorVerified) return [];
    const entry = {
      userId: distributorId,
      businessName: 'Eket Cold Hub',
      lga: 'Eket',
      coverageLgas: ['Eket', 'Abak'],
      storageCapacity: 'COOL_ROOM',
    };
    if (query.lga && !entry.coverageLgas.includes(query.lga) && entry.lga !== query.lga) {
      return [];
    }
    return [entry];
  },
};

const fakeCart = {
  async getCart() {
    const items = Array.from(cartLines.entries()).map(([batchId, quantity]) => ({
      batchId,
      quantity,
      distributorId,
      effectiveUnitPrice: 1000,
      lineTotal: quantity * 1000,
      isValid: true,
      flags: [],
      issues: [],
    }));
    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
    return {
      currency: 'NGN',
      itemCount: items.length,
      subtotalKobo: subtotal * 100,
      subtotal,
      canCheckout: items.length > 0,
      items,
      groups:
        items.length > 0 ? [{ distributorId, subtotalKobo: subtotal * 100, subtotal, items }] : [],
    };
  },
  async addItem(_userId: string, input: { batchId: string; quantity: number }) {
    cartLines.set(input.batchId, (cartLines.get(input.batchId) ?? 0) + input.quantity);
    return this.getCart();
  },
  async updateItem(_userId: string, batchId: string, input: { quantity: number }) {
    cartLines.set(batchId, input.quantity);
    return this.getCart();
  },
  async removeItem(_userId: string, batchId: string) {
    cartLines.delete(batchId);
    return this.getCart();
  },
  async clearCart() {
    cartLines.clear();
    return this.getCart();
  },
  async checkout(buyerId: string, input: { deliveryLga: string; paymentMethod: string }) {
    const preview = await this.getCart();
    const orderId = `30000000-0000-4000-8000-${String(++orderNumber).padStart(12, '0')}`;
    cartLines.clear();
    trackingEvents.push({
      fromStatus: null,
      toStatus: 'PENDING',
      note: 'Order created from cart checkout',
    });
    return {
      currency: 'NGN',
      clearedItemCount: preview.itemCount,
      orders: [
        {
          id: orderId,
          orderType: 'RETAIL',
          buyerId,
          sellerId: distributorId,
          status: 'PENDING',
          paymentMethod: input.paymentMethod,
          currency: 'NGN',
          totalAmountKobo: preview.subtotalKobo,
          totalAmount: preview.subtotal,
          deliveryLga: input.deliveryLga,
          items: [],
        },
      ],
    };
  },
};

let orderNumber = 0;
const fakeOrders = {
  async createWholesale(
    buyerId: string,
    input: {
      sellerId: string;
      deliveryLga: string;
      items: Array<{ batchId: string; quantity: number }>;
    },
  ) {
    if (!distributorVerified) {
      throw new ForbiddenException('Distributor account must be verified before buying wholesale');
    }
    const item = input.items[0];
    if (item.batchId === expiredBatchId) throw new ConflictException('Batch has expired');
    if (item.batchId === lastUnitBatchId) {
      if (lastUnitStock < item.quantity) throw new ConflictException('Insufficient stock');
      lastUnitStock -= item.quantity;
    } else {
      if (farmerStock < item.quantity) throw new ConflictException('Insufficient stock');
      farmerStock -= item.quantity;
    }
    const id = `30000000-0000-4000-8000-${String(++orderNumber).padStart(12, '0')}`;
    trackingEvents.length = 0;
    trackingEvents.push({ fromStatus: null, toStatus: 'PENDING', note: 'Order created' });
    return {
      id,
      orderType: 'WHOLESALE',
      buyerId,
      sellerId: input.sellerId,
      status: 'PENDING',
      paymentMethod: null,
      currency: 'NGN',
      totalAmountKobo: item.quantity * 100_000,
      totalAmount: item.quantity * 1000,
      deliveryLga: input.deliveryLga,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        {
          id: `item-${id}`,
          batchId: item.batchId,
          quantity: item.quantity,
          unitPriceAtPurchaseKobo: 100_000,
          unitPriceAtPurchase: 1000,
          discountPercentApplied: 0,
          lineTotalKobo: item.quantity * 100_000,
          lineTotal: item.quantity * 1000,
        },
      ],
    };
  },
  async updateStatus(id: string, _actorId: string, status: string, note?: string) {
    const previous = wholesaleStatus;
    if (status === 'CONFIRMED') wholesaleStatus = status;
    if (status === 'DELIVERED' && wholesaleStatus === 'CONFIRMED') {
      wholesaleStatus = status;
      childCreated = true;
      retailBatchExists = true;
    }
    if (status === 'CANCELLED' && wholesaleStatus !== 'CANCELLED') {
      wholesaleStatus = status;
      cancelStock += 2;
    } else if (status === 'CANCELLED') {
      throw new ConflictException('Cannot transition order');
    }
    trackingEvents.push({ fromStatus: previous, toStatus: wholesaleStatus, note: note ?? null });
    return {
      id,
      orderType: 'WHOLESALE',
      buyerId: distributorId,
      sellerId: farmerId,
      status: wholesaleStatus,
      paymentMethod: null,
      currency: 'NGN',
      totalAmountKobo: 200_000,
      totalAmount: 2000,
      deliveryLga: 'Eket',
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
  },
  async createRetail(
    buyerId: string,
    input: {
      sellerId: string;
      deliveryLga: string;
      paymentMethod: string;
      items: Array<{ batchId: string; quantity: number }>;
    },
  ) {
    if (!retailBatchExists) throw new ConflictException('Batch not found');
    return {
      id: `30000000-0000-4000-8000-${String(++orderNumber).padStart(12, '0')}`,
      orderType: 'RETAIL',
      buyerId,
      sellerId: input.sellerId,
      status: 'PENDING',
      paymentMethod: input.paymentMethod,
      currency: 'NGN',
      totalAmountKobo: 100_000,
      totalAmount: 1000,
      deliveryLga: input.deliveryLga,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    };
  },
  async routeRetail(input: { productId: string; quantity: number; deliveryLga: string }) {
    return {
      productId: input.productId,
      requestedQuantity: input.quantity,
      allocatedQuantity: input.quantity,
      shortfallQuantity: 0,
      isFullyMatched: true,
      deliveryLga: input.deliveryLga,
      currency: 'NGN',
      estimatedTotalNgn: input.quantity * 1000,
      routes: [
        {
          distributorId,
          businessName: 'Eket Cold Hub',
          lga: 'Eket',
          batches: [{ batchId: childBatchId, quantity: input.quantity, effectiveUnitPrice: 1000 }],
        },
      ],
    };
  },
  async getOrderTracking(orderId: string) {
    return {
      orderId,
      status: wholesaleStatus,
      deliveryLga: 'Eket',
      estimatedTransitHours: 1.5,
      events: trackingEvents,
    };
  },
};

const fakeProducts = {
  async getById(id: string) {
    return {
      id,
      name: 'Afang',
      localName: 'Okazi',
      category: 'Leafy vegetables',
      imageUrl: null,
      isHeritage: true,
      story: 'A heritage food of Akwa Ibom.',
      prepGuide: 'Wash and slice.',
      storageTips: 'Keep cool.',
      defaultShelfLifeHours: 96,
      retailStock: retailBatchExists
        ? [
            {
              id: childBatchId,
              ownerId: distributorId,
              quantityAvailable: 8,
              unitPrice: 1000,
              currency: 'NGN',
              lga: 'Eket',
            },
          ]
        : [],
    };
  },
};

const fakeSearch = {
  async search(query: { q?: string; page: number; limit: number }) {
    return {
      query: query.q ?? '',
      page: query.page,
      limit: query.limit,
      productsTotal: 1,
      batchesTotal: retailBatchExists ? 1 : 0,
      products: [{ id: productId, name: 'Afang', localName: 'Okazi', isHeritage: true }],
      batches: retailBatchExists ? [{ id: childBatchId, productId, lga: 'Eket' }] : [],
    };
  },
};

@Controller('e2e-health')
class E2eHealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

@Module({
  controllers: [
    E2eHealthController,
    AdminController,
    AlertsController,
    BatchesController,
    CartController,
    VerifiedDistributorsController,
    OrdersController,
    ProcurementController,
    ProductsController,
    SearchController,
  ],
  providers: [
    { provide: AuthService, useValue: fakeAuth },
    AuthGuard,
    RolesGuard,
    { provide: AdminService, useValue: fakeAdmin },
    { provide: AlertsService, useValue: fakeAlerts },
    { provide: BatchesService, useValue: fakeBatches },
    { provide: TemperatureLogsService, useValue: fakeTemperatureLogs },
    { provide: CartService, useValue: fakeCart },
    { provide: DistributorProfilesService, useValue: fakeDistributorProfiles },
    { provide: OrdersService, useValue: fakeOrders },
    { provide: ProcurementService, useValue: fakeProcurement },
    { provide: ProductsService, useValue: fakeProducts },
    { provide: SearchService, useValue: fakeSearch },
  ],
})
class CropBridgeFlowTestModule {}

function headers(role: TestRole): HeadersInit {
  return { 'content-type': 'application/json', 'x-test-role': role };
}

describe('CropBridge HTTP lifecycle E2E (CB-15 + CB-34)', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(CropBridgeFlowTestModule, { bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  test('farmer lists, distributor transfers unchanged shelf life, customer buys heritage stock', async () => {
    farmerVerified = true;
    distributorVerified = true;
    farmerStock = 10;
    wholesaleStatus = 'PENDING';
    childCreated = false;
    retailBatchExists = false;

    const listed = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: headers('FARMER'),
      body: JSON.stringify({
        productId,
        unit: 'basket',
        quantityAvailable: 10,
        unitPrice: 1000,
        lga: 'Uyo',
        harvestedAt,
        expiresAt,
      }),
    });
    expect(listed.status).toBe(201);
    const batch = (await listed.json()) as { id: string; harvestedAt: string; expiresAt: string };
    expect(batch.id).toBe(sourceBatchId);

    const wholesale = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({
        sellerId: farmerId,
        deliveryLga: 'Eket',
        items: [{ batchId: sourceBatchId, quantity: 2 }],
      }),
    });
    expect(wholesale.status).toBe(201);
    const order = (await wholesale.json()) as { id: string };

    const confirmed = await fetch(`${baseUrl}/api/v1/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: headers('FARMER'),
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    expect(confirmed.status).toBe(200);
    const delivered = await fetch(`${baseUrl}/api/v1/orders/${order.id}/status`, {
      method: 'PATCH',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({ status: 'DELIVERED' }),
    });
    expect(delivered.status).toBe(200);
    expect(childCreated).toBe(true);
    const child = (await fakeBatches.getById(childBatchId)) as {
      harvestedAt: Date;
      expiresAt: Date;
    };
    expect(child.harvestedAt.toISOString()).toBe(batch.harvestedAt);
    expect(child.expiresAt.toISOString()).toBe(batch.expiresAt);

    const retail = await fetch(`${baseUrl}/api/v1/orders/retail`, {
      method: 'POST',
      headers: headers('CUSTOMER'),
      body: JSON.stringify({
        sellerId: distributorId,
        deliveryLga: 'Abak',
        paymentMethod: 'MOCK_PAID',
        items: [{ batchId: childBatchId, quantity: 1 }],
      }),
    });
    expect(retail.status).toBe(201);

    const expired = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({
        sellerId: farmerId,
        deliveryLga: 'Eket',
        items: [{ batchId: expiredBatchId, quantity: 1 }],
      }),
    });
    expect(expired.status).toBe(409);
  });

  test('concurrent last-unit checkout cannot oversell and cancellation restores stock once', async () => {
    lastUnitStock = 1;
    const request = () =>
      fetch(`${baseUrl}/api/v1/orders/wholesale`, {
        method: 'POST',
        headers: headers('DISTRIBUTOR'),
        body: JSON.stringify({
          sellerId: farmerId,
          deliveryLga: 'Eket',
          items: [{ batchId: lastUnitBatchId, quantity: 1 }],
        }),
      });
    const responses = await Promise.all([request(), request()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(lastUnitStock).toBe(0);

    wholesaleStatus = 'PENDING';
    cancelStock = 0;
    const cancelled = await fetch(
      `${baseUrl}/api/v1/orders/30000000-0000-4000-8000-000000000099/status`,
      {
        method: 'PATCH',
        headers: headers('FARMER'),
        body: JSON.stringify({ status: 'CANCELLED' }),
      },
    );
    expect(cancelled.status).toBe(200);
    const repeated = await fetch(
      `${baseUrl}/api/v1/orders/30000000-0000-4000-8000-000000000099/status`,
      {
        method: 'PATCH',
        headers: headers('FARMER'),
        body: JSON.stringify({ status: 'CANCELLED' }),
      },
    );
    expect(repeated.status).toBe(409);
    expect(cancelStock).toBe(2);

    const heritage = await fetch(`${baseUrl}/api/v1/products/${productId}`);
    expect(heritage.status).toBe(200);
    const product = (await heritage.json()) as {
      isHeritage: boolean;
      retailStock: Array<{ id: string }>;
    };
    expect(product.isHeritage).toBe(true);
    expect(product.retailStock.map(({ id }) => id)).toContain(childBatchId);
  });

  test('Phase 6-9 flow: gating, admin verify & audit, storage/temp breach, procurement, routing, cart, tracking, search', async () => {
    farmerVerified = false;
    distributorVerified = false;
    farmerStock = 10;
    wholesaleStatus = 'PENDING';
    childCreated = false;
    retailBatchExists = false;
    tempBreachCount = 0;
    auditEvents.length = 0;
    cartLines.clear();

    // Unverified farmer & distributor blocked
    const unverifiedBatch = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: headers('FARMER'),
      body: JSON.stringify({
        productId,
        unit: 'basket',
        quantityAvailable: 10,
        unitPrice: 1000,
        lga: 'Uyo',
        storageNeeds: 'COOL_ROOM',
        harvestedAt,
        expiresAt,
      }),
    });
    expect(unverifiedBatch.status).toBe(403);

    const unverifiedOrder = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({
        sellerId: farmerId,
        deliveryLga: 'Eket',
        items: [{ batchId: sourceBatchId, quantity: 2 }],
      }),
    });
    expect(unverifiedOrder.status).toBe(403);

    // Non-admin blocked from admin endpoints
    const nonAdminVerify = await fetch(`${baseUrl}/api/v1/admin/farmers/${farmerId}/verify`, {
      method: 'PATCH',
      headers: headers('CUSTOMER'),
      body: JSON.stringify({ status: 'VERIFIED' }),
    });
    expect(nonAdminVerify.status).toBe(403);

    // Admin verifies both farmer & distributor and records audit logs
    const verifyFarmer = await fetch(`${baseUrl}/api/v1/admin/farmers/${farmerId}/verify`, {
      method: 'PATCH',
      headers: headers('ADMIN'),
      body: JSON.stringify({ status: 'VERIFIED', notes: 'Farm checked' }),
    });
    expect(verifyFarmer.status).toBe(200);

    const verifyDistributor = await fetch(
      `${baseUrl}/api/v1/admin/distributors/${distributorId}/verify`,
      {
        method: 'PATCH',
        headers: headers('ADMIN'),
        body: JSON.stringify({ status: 'VERIFIED', notes: 'Warehouse checked' }),
      },
    );
    expect(verifyDistributor.status).toBe(200);

    // Farmer lists batch with storageNeeds and pickup window
    const listed = await fetch(`${baseUrl}/api/v1/batches`, {
      method: 'POST',
      headers: headers('FARMER'),
      body: JSON.stringify({
        productId,
        unit: 'basket',
        quantityAvailable: 10,
        unitPrice: 1000,
        lga: 'Uyo',
        storageNeeds: 'COOL_ROOM',
        pickupWindowStart,
        pickupWindowEnd,
        harvestedAt,
        expiresAt,
      }),
    });
    expect(listed.status).toBe(201);
    const createdBatch = (await listed.json()) as {
      storageNeeds: string;
      harvestedAt: string;
      expiresAt: string;
    };
    expect(createdBatch.storageNeeds).toBe('COOL_ROOM');

    // Manual temperature breach triggers alert & audit log
    const tempLog = await fetch(`${baseUrl}/api/v1/batches/${sourceBatchId}/temperature-logs`, {
      method: 'POST',
      headers: headers('FARMER'),
      body: JSON.stringify({
        recordedTempC: 24,
        storageCondition: 'COOL_ROOM',
        note: 'Door left open during loading',
      }),
    });
    expect(tempLog.status).toBe(201);
    expect(((await tempLog.json()) as { temperatureBreach: boolean }).temperatureBreach).toBe(true);

    const alerts = await fetch(`${baseUrl}/api/v1/alerts/expiring`, {
      headers: headers('FARMER'),
    });
    expect(alerts.status).toBe(200);
    expect(
      ((await alerts.json()) as { temperatureBreachCount: number }).temperatureBreachCount,
    ).toBe(1);

    const auditLogs = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
      headers: headers('ADMIN'),
    });
    expect(auditLogs.status).toBe(200);
    const logs = (await auditLogs.json()) as Array<{ action: string }>;
    expect(logs.map((entry) => entry.action)).toEqual([
      'FARMER_VERIFICATION_UPDATED',
      'DISTRIBUTOR_VERIFICATION_UPDATED',
      'TEMP_BREACH_LOGGED',
    ]);

    // Procurement matcher allocates FEFO wholesale stock
    const matchRes = await fetch(`${baseUrl}/api/v1/procurement/match`, {
      method: 'POST',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({ productId, quantityNeeded: 4 }),
    });
    expect(matchRes.status).toBe(201);
    const match = (await matchRes.json()) as { isFullyMatched: boolean; allocatedQuantity: number };
    expect(match.isFullyMatched).toBe(true);
    expect(match.allocatedQuantity).toBe(4);

    // Wholesale order -> confirm -> deliver preserves shelf life & storageNeeds
    const wholesale = await fetch(`${baseUrl}/api/v1/orders/wholesale`, {
      method: 'POST',
      headers: headers('DISTRIBUTOR'),
      body: JSON.stringify({
        sellerId: farmerId,
        deliveryLga: 'Eket',
        items: [{ batchId: sourceBatchId, quantity: 3 }],
      }),
    });
    expect(wholesale.status).toBe(201);
    const wholesaleOrder = (await wholesale.json()) as { id: string };

    expect(
      (
        await fetch(`${baseUrl}/api/v1/orders/${wholesaleOrder.id}/status`, {
          method: 'PATCH',
          headers: headers('FARMER'),
          body: JSON.stringify({ status: 'CONFIRMED', note: 'Ready for pickup' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/orders/${wholesaleOrder.id}/status`, {
          method: 'PATCH',
          headers: headers('DISTRIBUTOR'),
          body: JSON.stringify({ status: 'DELIVERED', note: 'Received at Eket warehouse' }),
        })
      ).status,
    ).toBe(200);

    const child = (await fakeBatches.getById(childBatchId)) as {
      harvestedAt: Date;
      expiresAt: Date;
      storageNeeds: string;
    };
    expect(child.harvestedAt.toISOString()).toBe(createdBatch.harvestedAt);
    expect(child.expiresAt.toISOString()).toBe(createdBatch.expiresAt);
    expect(child.storageNeeds).toBe('COOL_ROOM');

    // Order tracking timeline
    const tracking = await fetch(`${baseUrl}/api/v1/orders/${wholesaleOrder.id}/tracking`, {
      headers: headers('DISTRIBUTOR'),
    });
    expect(tracking.status).toBe(200);
    const trackingBody = (await tracking.json()) as {
      status: string;
      events: Array<{ toStatus: string }>;
    };
    expect(trackingBody.status).toBe('DELIVERED');
    expect(trackingBody.events.map((e) => e.toStatus)).toEqual([
      'PENDING',
      'CONFIRMED',
      'DELIVERED',
    ]);

    // Verified distributor directory & retail routing
    const verifiedDirs = await fetch(`${baseUrl}/api/v1/distributors/verified?lga=Abak`);
    expect(verifiedDirs.status).toBe(200);
    expect(((await verifiedDirs.json()) as Array<{ userId: string }>)[0]?.userId).toBe(
      distributorId,
    );

    const routeRes = await fetch(`${baseUrl}/api/v1/orders/retail/route`, {
      method: 'POST',
      headers: headers('CUSTOMER'),
      body: JSON.stringify({ productId, quantity: 2, deliveryLga: 'Abak' }),
    });
    expect(routeRes.status).toBe(201);
    expect(((await routeRes.json()) as { isFullyMatched: boolean }).isFullyMatched).toBe(true);

    // Persistent cart add -> view -> checkout
    const addCart = await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: headers('CUSTOMER'),
      body: JSON.stringify({ batchId: childBatchId, quantity: 2 }),
    });
    expect(addCart.status).toBe(201);

    const cartView = await fetch(`${baseUrl}/api/v1/cart`, {
      headers: headers('CUSTOMER'),
    });
    expect(cartView.status).toBe(200);
    expect(((await cartView.json()) as { subtotal: number }).subtotal).toBe(2000);

    const cartCheckout = await fetch(`${baseUrl}/api/v1/cart/checkout`, {
      method: 'POST',
      headers: headers('CUSTOMER'),
      body: JSON.stringify({ deliveryLga: 'Abak', paymentMethod: 'PAY_ON_DELIVERY' }),
    });
    expect(cartCheckout.status).toBe(201);
    expect(((await cartCheckout.json()) as { clearedItemCount: number }).clearedItemCount).toBe(1);

    // Unified search returns heritage product + buyable retail batch
    const searchRes = await fetch(`${baseUrl}/api/v1/search?q=afang&heritage=true`);
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      productsTotal: number;
      batchesTotal: number;
    };
    expect(searchBody.productsTotal).toBe(1);
    expect(searchBody.batchesTotal).toBe(1);
  });
});
