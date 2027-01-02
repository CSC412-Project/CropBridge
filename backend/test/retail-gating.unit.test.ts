import { afterEach, describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import type { AuditService } from '../src/audit/audit.service';
import type { BatchesRepository } from '../src/batches/batches.repository';
import { BatchesService } from '../src/batches/batches.service';
import type { FarmerProfilesService } from '../src/farmers/farmer-profiles.service';
import type { DistributorProfilesRepository } from '../src/distributors/distributor-profiles.repository';
import { DistributorProfilesService } from '../src/distributors/distributor-profiles.service';
import { listVerifiedDistributorsQuerySchema } from '../src/distributors/distributor-profile.schemas';
import type { OrdersRepository, OrdersTransactionScope } from '../src/orders/orders.repository';
import { OrdersService } from '../src/orders/orders.service';
import type { ProductsRepository } from '../src/products/products.repository';
import { ProductsService } from '../src/products/products.service';
import type { Batch, Order, OrderItem, Product } from '../src/db/schema';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';
const ITEM_ID = '40000000-0000-4000-8000-000000000001';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const CUSTOMER_ID = 'seed-user-customer-abak';

const PRODUCT_ROW: Product = {
  id: PRODUCT_ID,
  name: 'Afang',
  localName: 'Afang',
  category: 'Leafy Vegetables',
  imageUrl: null,
  isHeritage: true,
  story: null,
  prepGuide: null,
  storageTips: null,
  defaultShelfLifeHours: 48,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const BATCH_ROW: Batch = {
  id: BATCH_ID,
  productId: PRODUCT_ID,
  ownerId: DISTRIBUTOR_ID,
  sourceBatchId: null,
  lga: 'Eket',
  unit: 'bundle',
  quantityAvailable: 10,
  unitPriceKobo: 250_000,
  harvestedAt: new Date(Date.now() - 12 * 3_600_000),
  expiresAt: new Date(Date.now() + 72 * 3_600_000),
  createdAt: new Date(),
  updatedAt: new Date(),
  isFlagged: false,
  flagReason: null,
  storageNeeds: 'AMBIENT',
  actualStorage: 'AMBIENT',
  pickupWindowStart: null,
  pickupWindowEnd: null,
};

const originalRequireVerification = process.env.REQUIRE_DISTRIBUTOR_VERIFICATION;

afterEach(() => {
  if (originalRequireVerification === undefined) {
    delete process.env.REQUIRE_DISTRIBUTOR_VERIFICATION;
  } else {
    process.env.REQUIRE_DISTRIBUTOR_VERIFICATION = originalRequireVerification;
  }
});

describe('retail marketplace verification gating', () => {
  test('batches retail listing requests verified distributors when enabled and wholesale never does', async () => {
    const calls: unknown[][] = [];
    const batchesRepository = {
      async listMarketplace(...args: unknown[]) {
        calls.push(args);
        return [];
      },
    } as unknown as BatchesRepository;
    const temperatureLogs = {
      async findRecentBreachCountsByBatchIds() {
        return new Map<string, number>();
      },
    };
    const service = new BatchesService(
      batchesRepository,
      {} as ProductsRepository,
      {} as AuditService,
      {} as FarmerProfilesService,
      temperatureLogs as never,
    );

    await service.listRetail({});
    await service.listWholesale({});

    expect(calls[0][0]).toBe('DISTRIBUTOR');
    expect(calls[0][3]).toBe(true);
    expect(calls[1][0]).toBe('FARMER');
    expect(calls[1][3]).toBe(false);
  });

  test('batches retail listing disables the verification gate only when env is explicitly false', async () => {
    process.env.REQUIRE_DISTRIBUTOR_VERIFICATION = 'false';
    const calls: unknown[][] = [];
    const service = new BatchesService(
      {
        async listMarketplace(...args: unknown[]) {
          calls.push(args);
          return [];
        },
      } as unknown as BatchesRepository,
      {} as ProductsRepository,
      {} as AuditService,
      {} as FarmerProfilesService,
      {
        async findRecentBreachCountsByBatchIds() {
          return new Map<string, number>();
        },
      } as never,
    );

    await service.listRetail({});

    expect(calls[0][3]).toBe(false);
  });

  test('product detail requests verified distributor retail stock by default', async () => {
    let captured: unknown[] | undefined;
    const productsRepository = {
      async findById() {
        return PRODUCT_ROW;
      },
      async findBuyableRetailStock(...args: unknown[]) {
        captured = args;
        return [];
      },
    } as unknown as ProductsRepository;
    const service = new ProductsService(productsRepository, {
      async findRecentBreachCountsByBatchIds() {
        return new Map<string, number>();
      },
    } as never);

    await service.getById(PRODUCT_ID, { lga: 'Eket' });

    expect(captured?.[0]).toBe(PRODUCT_ID);
    expect(captured?.[1]).toBe('Eket');
    expect(captured?.[3]).toBe(true);
  });
});

describe('retail order verification gating', () => {
  function makeOrdersService(verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | null) {
    let lockCalls = 0;
    const order: Order = {
      id: ORDER_ID,
      orderType: 'RETAIL',
      buyerId: CUSTOMER_ID,
      sellerId: DISTRIBUTOR_ID,
      status: 'PENDING',
      paymentMethod: 'MOCK_PAID',
      currency: 'NGN',
      totalAmountKobo: 250_000,
      deliveryLga: 'Abak',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const item: OrderItem = {
      id: ITEM_ID,
      orderId: ORDER_ID,
      batchId: BATCH_ID,
      quantity: 1,
      unitPriceAtPurchaseKobo: 250_000,
      discountPercentApplied: 0,
    };
    const scope = {
      async findUserById() {
        return { id: DISTRIBUTOR_ID, role: 'DISTRIBUTOR', lga: 'Eket' } as const;
      },
      async findDistributorProfileByUserId() {
        if (verificationStatus === null) return undefined;
        return { verificationStatus, onboardingCompleted: true };
      },
      async lockBatchesByIds() {
        lockCalls += 1;
        return [BATCH_ROW];
      },
      async decrementBatchQuantity() {},
      async insertOrder() {
        return order;
      },
      async insertOrderItems() {
        return [item];
      },
      async insertOrderStatusEvent(values: Record<string, unknown>) {
        return { id: '60000000-0000-4000-8000-000000000001', ...values };
      },
    } as unknown as OrdersTransactionScope;
    const repository = {
      async withTransaction<T>(work: (scope: OrdersTransactionScope) => Promise<T>) {
        return work(scope);
      },
    } as unknown as OrdersRepository;
    const service = new OrdersService(
      repository,
      {
        async log() {
          return {} as never;
        },
      } as unknown as AuditService,
      {} as DistributorProfilesService,
    );
    return { service, lockCalls: () => lockCalls };
  }

  const input = {
    sellerId: DISTRIBUTOR_ID,
    deliveryLga: 'Abak',
    paymentMethod: 'MOCK_PAID' as const,
    items: [{ batchId: BATCH_ID, quantity: 1 }],
    acknowledgeTransitRisk: false,
  };

  test('rejects PENDING, REJECTED and missing distributor profiles before locking stock', async () => {
    for (const status of ['PENDING', 'REJECTED', null] as const) {
      const { service, lockCalls } = makeOrdersService(status);
      await expect(service.createRetail(CUSTOMER_ID, input)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(lockCalls()).toBe(0);
    }
  });

  test('allows a VERIFIED distributor seller to complete retail checkout', async () => {
    const { service, lockCalls } = makeOrdersService('VERIFIED');
    const order = await service.createRetail(CUSTOMER_ID, input);
    expect(order.orderType).toBe('RETAIL');
    expect(order.sellerId).toBe(DISTRIBUTOR_ID);
    expect(lockCalls()).toBe(1);
  });

  test('only skips verification when REQUIRE_DISTRIBUTOR_VERIFICATION=false', async () => {
    process.env.REQUIRE_DISTRIBUTOR_VERIFICATION = 'false';
    const { service, lockCalls } = makeOrdersService('PENDING');
    const order = await service.createRetail(CUSTOMER_ID, input);
    expect(order.orderType).toBe('RETAIL');
    expect(lockCalls()).toBe(1);
  });
});

describe('verified distributor public directory', () => {
  test('forwards lga filter and strips private distributor fields', async () => {
    let receivedLga: string | undefined;
    const repository = {
      async findVerifiedPublic(lga?: string) {
        receivedLga = lga;
        return [
          {
            userId: DISTRIBUTOR_ID,
            businessName: 'Eket Fresh Depot',
            lga: 'Eket',
            coverageLgas: ['Eket', 'Abak'],
            storageCapacity: 'COOL_ROOM',
            phone: '+2348000000000',
            warehouseAddress: '12 Market Road, Eket',
            email: 'private@cropbridge.test',
          },
        ];
      },
    } as unknown as DistributorProfilesRepository;
    const service = new DistributorProfilesService(repository, {} as AuditService);

    const result = await service.listVerified('Eket');

    expect(receivedLga).toBe('Eket');
    expect(result).toEqual([
      {
        userId: DISTRIBUTOR_ID,
        businessName: 'Eket Fresh Depot',
        lga: 'Eket',
        coverageLgas: ['Eket', 'Abak'],
        storageCapacity: 'COOL_ROOM',
      },
    ]);
    expect(Object.keys(result[0])).not.toContain('phone');
    expect(Object.keys(result[0])).not.toContain('email');
    expect(Object.keys(result[0])).not.toContain('warehouseAddress');
  });

  test('validates the optional lga query against the 31 Akwa Ibom LGAs', () => {
    expect(listVerifiedDistributorsQuerySchema.parse({})).toEqual({});
    expect(listVerifiedDistributorsQuerySchema.parse({ lga: 'Uyo' })).toEqual({ lga: 'Uyo' });
    expect(() => listVerifiedDistributorsQuerySchema.parse({ lga: 'Lagos' })).toThrow();
  });
});
