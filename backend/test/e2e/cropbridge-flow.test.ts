import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { IncomingHttpHeaders } from 'node:http';
import { ConflictException, Controller, Get, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from '../../src/app.setup';
import { AuthService } from '../../src/auth/auth.service';
import type { PublicUser } from '../../src/auth/auth.types';
import { AuthGuard } from '../../src/auth/guards/auth.guard';
import { RolesGuard } from '../../src/auth/guards/roles.guard';
import { BatchesController } from '../../src/batches/batches.controller';
import { BatchesService } from '../../src/batches/batches.service';
import { ProductsController } from '../../src/products/products.controller';
import { ProductsService } from '../../src/products/products.service';
import { OrdersController } from '../../src/orders/orders.controller';
import { OrdersService } from '../../src/orders/orders.service';

const farmerId = 'e2e-farmer';
const distributorId = 'e2e-distributor';
const customerId = 'e2e-customer';
const productId = '10000000-0000-4000-8000-000000000010';
const sourceBatchId = '20000000-0000-4000-8000-000000000010';
const childBatchId = '20000000-0000-4000-8000-000000000011';
const expiredBatchId = '20000000-0000-4000-8000-000000000012';
const lastUnitBatchId = '20000000-0000-4000-8000-000000000013';
const harvestedAt = '2026-12-20T08:00:00.000Z';
const expiresAt = '2026-12-24T08:00:00.000Z';

function userFor(role: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER'): PublicUser {
  const id = role === 'FARMER' ? farmerId : role === 'DISTRIBUTOR' ? distributorId : customerId;
  return {
    id,
    name: `${role} E2E`,
    email: `${id}@cropbridge.test`,
    emailVerified: true,
    image: null,
    role,
    lga: role === 'FARMER' ? 'Uyo' : role === 'DISTRIBUTOR' ? 'Eket' : 'Abak',
    createdAt: new Date(harvestedAt),
    updatedAt: new Date(harvestedAt),
  };
}

const usersByRole = {
  FARMER: userFor('FARMER'),
  DISTRIBUTOR: userFor('DISTRIBUTOR'),
  CUSTOMER: userFor('CUSTOMER'),
};
const fakeAuth = {
  async getSession(headers: IncomingHttpHeaders) {
    const rawRole = headers['x-test-role'];
    const role = Array.isArray(rawRole) ? rawRole[0] : rawRole;
    if (role !== 'FARMER' && role !== 'DISTRIBUTOR' && role !== 'CUSTOMER') return null;
    const user = usersByRole[role];
    return {
      user,
      session: {
        id: `session-${user.id}`,
        userId: user.id,
        expiresAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    };
  },
  async handleNodeRequest() {},
};

let farmerStock = 10;
let lastUnitStock = 1;
let wholesaleStatus = 'PENDING';
let childCreated = false;
let cancelStock = 0;
let retailBatchExists = false;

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
    },
  ) {
    return {
      id: sourceBatchId,
      productId: input.productId,
      ownerId,
      sourceBatchId: null,
      lga: input.lga,
      unit: input.unit,
      quantityAvailable: input.quantityAvailable,
      unitPrice: input.unitPrice,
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
      ownerId: farmerId,
      sourceBatchId: null,
      lga: 'Uyo',
      unit: 'basket',
      quantityAvailable: id === lastUnitBatchId ? lastUnitStock : farmerStock,
      unitPrice: 1000,
      harvestedAt: new Date(harvestedAt),
      expiresAt: new Date(expiresAt),
      freshnessStatus: 'FRESH',
      isBuyable: true,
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
  async updateStatus(id: string, actorId: string, status: string) {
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

@Controller('e2e-health')
class E2eHealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}

@Module({
  controllers: [E2eHealthController, BatchesController, OrdersController, ProductsController],
  providers: [
    { provide: AuthService, useValue: fakeAuth },
    AuthGuard,
    RolesGuard,
    { provide: BatchesService, useValue: fakeBatches },
    { provide: OrdersService, useValue: fakeOrders },
    { provide: ProductsService, useValue: fakeProducts },
  ],
})
class CropBridgeFlowTestModule {}

function headers(role: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER'): HeadersInit {
  return { 'content-type': 'application/json', 'x-test-role': role };
}

describe('CropBridge HTTP lifecycle E2E (CB-15)', () => {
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
});
