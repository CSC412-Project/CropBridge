import { describe, expect, test } from 'bun:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuditService } from '../src/audit/audit.service';
import { DistributorProfilesService } from '../src/distributors/distributor-profiles.service';
import { OrdersRepository, type OrdersTransactionScope } from '../src/orders/orders.repository';
import { OrdersService } from '../src/orders/orders.service';
import type { Batch } from '../src/db/schema';

const BUYER_ID = 'buyer-user';
const SELLER_ID = 'seller-user';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';

function makeBatch(isFlagged: boolean): Batch {
  const now = new Date('2026-12-21T00:00:00.000Z');
  return {
    id: BATCH_ID,
    productId: PRODUCT_ID,
    ownerId: SELLER_ID,
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'bundle',
    quantityAvailable: 4,
    unitPriceKobo: 100_000,
    harvestedAt: new Date(now.getTime() - 3_600_000),
    expiresAt: new Date(now.getTime() + 72 * 3_600_000),
    createdAt: now,
    updatedAt: now,
    isFlagged,
    flagReason: isFlagged ? 'admin review' : null,
    storageNeeds: 'AMBIENT',
    actualStorage: 'AMBIENT',
    pickupWindowStart: null,
    pickupWindowEnd: null,
  };
}

function makeScope(role: 'FARMER' | 'DISTRIBUTOR', isSuspended: boolean, flagged: boolean) {
  let batchLocks = 0;
  const scope: OrdersTransactionScope = {
    async findUserById(id) {
      return id === SELLER_ID
        ? { id, role, lga: 'Uyo', isSuspended }
        : { id, role: 'CUSTOMER', lga: 'Abak', isSuspended: false };
    },
    async findDistributorProfileByUserId() {
      return { verificationStatus: 'VERIFIED', onboardingCompleted: true };
    },
    async lockOrderById() {
      return undefined;
    },
    async lockBatchesByIds() {
      batchLocks += 1;
      return [makeBatch(flagged)];
    },
    async findBatchesByIds() {
      return [];
    },
    async findOrderItemsByOrderId() {
      return [];
    },
    async decrementBatchQuantity() {},
    async restoreBatchQuantity() {},
    async insertOrder() {
      return undefined;
    },
    async insertOrderItems() {
      return [];
    },
    async insertOrderStatusEvent() {
      return undefined;
    },
    async insertBatches() {},
    async updateOrderStatusIfCurrent() {
      return undefined;
    },
  };
  return { scope, getBatchLocks: () => batchLocks };
}

function createService(scope: OrdersTransactionScope): OrdersService {
  class TestRepository extends OrdersRepository {
    override async withTransaction<T>(work: (tx: OrdersTransactionScope) => Promise<T>) {
      return work(scope);
    }
  }
  class TestAuditService extends AuditService {
    override async log() {
      throw new Error('Audit logging should not be reached for rejected orders');
    }
  }
  class TestDistributorProfilesService extends DistributorProfilesService {
    override async assertCanWholesale() {}
  }
  return new OrdersService(
    new TestRepository(),
    new TestAuditService(),
    new TestDistributorProfilesService(),
  );
}

const wholesaleInput = {
  sellerId: SELLER_ID,
  deliveryLga: 'Abak',
  items: [{ batchId: BATCH_ID, quantity: 1 }],
  acknowledgeTransitRisk: false,
};

const retailInput = {
  ...wholesaleInput,
  paymentMethod: 'MOCK_PAID' as const,
};

describe('OrdersService direct order checks', () => {
  test.each([
    [
      'retail',
      'DISTRIBUTOR',
      () =>
        createService(makeScope('DISTRIBUTOR', false, true).scope).createRetail(
          BUYER_ID,
          retailInput,
        ),
    ],
    [
      'wholesale',
      'FARMER',
      () =>
        createService(makeScope('FARMER', false, true).scope).createWholesale(
          BUYER_ID,
          wholesaleInput,
        ),
    ],
  ] as const)('rejects flagged batches for direct %s orders', async (_tier, _role, create) => {
    await expect(create()).rejects.toBeInstanceOf(BadRequestException);
  });

  test.each([
    [
      'retail',
      'DISTRIBUTOR',
      () => {
        const { scope, getBatchLocks } = makeScope('DISTRIBUTOR', true, false);
        return {
          create: () => createService(scope).createRetail(BUYER_ID, retailInput),
          getBatchLocks,
        };
      },
    ],
    [
      'wholesale',
      'FARMER',
      () => {
        const { scope, getBatchLocks } = makeScope('FARMER', true, false);
        return {
          create: () => createService(scope).createWholesale(BUYER_ID, wholesaleInput),
          getBatchLocks,
        };
      },
    ],
  ] as const)('rejects suspended sellers for direct %s orders', async (_tier, _role, setup) => {
    const { create, getBatchLocks } = setup();
    await expect(create()).rejects.toBeInstanceOf(ForbiddenException);
    expect(getBatchLocks()).toBe(0);
  });
});
