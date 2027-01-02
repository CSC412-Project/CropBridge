import { describe, expect, test } from 'bun:test';
import type { Batch } from '../src/db/schema';
import { createRetailRouteSchema } from '../src/orders/order.schemas';
import {
  buildRetailRoutePlan,
  type RetailRouteCandidateRow,
  type RetailRouteDistributor,
} from '../src/orders/retail-routing.util';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-20T06:00:00.000Z');

const A: RetailRouteDistributor = {
  userId: 'dist-a',
  businessName: 'Eket Fresh Depot',
  lga: 'Eket',
  coverageLgas: ['Eket', 'Abak'],
  storageCapacity: 'COOL_ROOM',
  verificationStatus: 'VERIFIED',
};

const B: RetailRouteDistributor = {
  userId: 'dist-b',
  businessName: 'Uyo Market Hub',
  lga: 'Uyo',
  coverageLgas: ['Uyo', 'Abak', 'Ini'],
  storageCapacity: 'AMBIENT',
  verificationStatus: 'VERIFIED',
};

const PENDING: RetailRouteDistributor = {
  userId: 'dist-pending',
  businessName: 'Unverified Depot',
  lga: 'Eket',
  coverageLgas: ['Abak', 'Ini'],
  storageCapacity: 'AMBIENT',
  verificationStatus: 'PENDING',
};

const UNCOVERED: RetailRouteDistributor = {
  userId: 'dist-uncovered',
  businessName: 'Uyo Only Depot',
  lga: 'Uyo',
  coverageLgas: ['Uyo'],
  storageCapacity: 'AMBIENT',
  verificationStatus: 'VERIFIED',
};

function makeBatch(overrides: Partial<Batch> & { id: string; ownerId: string }): Batch {
  return {
    id: overrides.id,
    productId: overrides.productId ?? PRODUCT_ID,
    ownerId: overrides.ownerId,
    sourceBatchId: null,
    lga: overrides.lga ?? 'Eket',
    unit: overrides.unit ?? 'bundle',
    quantityAvailable: overrides.quantityAvailable ?? 10,
    unitPriceKobo: overrides.unitPriceKobo ?? 250_000,
    harvestedAt: overrides.harvestedAt ?? new Date('2026-12-19T00:00:00.000Z'),
    expiresAt: overrides.expiresAt ?? new Date('2026-12-23T00:00:00.000Z'),
    createdAt: overrides.createdAt ?? new Date('2026-12-19T00:00:00.000Z'),
    updatedAt: overrides.updatedAt ?? new Date('2026-12-19T00:00:00.000Z'),
    isFlagged: overrides.isFlagged ?? false,
    flagReason: overrides.flagReason ?? null,
    storageNeeds: overrides.storageNeeds ?? 'AMBIENT',
    actualStorage: overrides.actualStorage ?? 'AMBIENT',
    pickupWindowStart: overrides.pickupWindowStart ?? null,
    pickupWindowEnd: overrides.pickupWindowEnd ?? null,
  };
}

function candidates(): RetailRouteCandidateRow[] {
  return [
    {
      batch: makeBatch({
        id: 'batch-a-1',
        ownerId: A.userId,
        lga: 'Eket',
        quantityAvailable: 2,
        expiresAt: new Date('2026-12-22T12:00:00.000Z'),
      }),
      distributor: A,
    },
    {
      batch: makeBatch({
        id: 'batch-a-2',
        ownerId: A.userId,
        lga: 'Eket',
        quantityAvailable: 3,
        expiresAt: new Date('2026-12-23T00:00:00.000Z'),
      }),
      distributor: A,
    },
    {
      batch: makeBatch({
        id: 'batch-b-1',
        ownerId: B.userId,
        lga: 'Uyo',
        quantityAvailable: 5,
        unitPriceKobo: 100_000,
        expiresAt: new Date('2026-12-22T18:00:00.000Z'),
      }),
      distributor: B,
    },
    {
      batch: makeBatch({
        id: 'batch-unverified',
        ownerId: PENDING.userId,
        lga: 'Eket',
        quantityAvailable: 20,
        expiresAt: new Date('2026-12-21T12:00:00.000Z'),
      }),
      distributor: PENDING,
    },
    {
      batch: makeBatch({
        id: 'batch-uncovered',
        ownerId: UNCOVERED.userId,
        lga: 'Uyo',
        quantityAvailable: 20,
        expiresAt: new Date('2026-12-21T14:00:00.000Z'),
      }),
      distributor: UNCOVERED,
    },
    {
      batch: makeBatch({
        id: 'batch-flagged',
        ownerId: A.userId,
        lga: 'Eket',
        quantityAvailable: 20,
        isFlagged: true,
        expiresAt: new Date('2026-12-21T01:00:00.000Z'),
      }),
      distributor: A,
    },
    {
      batch: makeBatch({
        id: 'batch-expired',
        ownerId: A.userId,
        lga: 'Eket',
        quantityAvailable: 20,
        expiresAt: new Date('2026-12-20T05:00:00.000Z'),
      }),
      distributor: A,
    },
  ];
}

describe('retail route schema', () => {
  test('parses a valid route request and rejects invalid fields', () => {
    expect(
      createRetailRouteSchema.parse({
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Abak',
      }),
    ).toEqual({ productId: PRODUCT_ID, quantity: 2, deliveryLga: 'Abak' });

    expect(
      createRetailRouteSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Lagos',
      }).success,
    ).toBe(false);
    expect(
      createRetailRouteSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 0,
        deliveryLga: 'Abak',
      }).success,
    ).toBe(false);
    expect(
      createRetailRouteSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 1.5,
        deliveryLga: 'Abak',
      }).success,
    ).toBe(false);
    expect(
      createRetailRouteSchema.safeParse({
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Abak',
        sellerId: A.userId,
      }).success,
    ).toBe(false);
  });
});

describe('buildRetailRoutePlan', () => {
  test('selects FEFO verified stock, splits across distributors and totals NGN', () => {
    const plan = buildRetailRoutePlan(candidates(), {
      productId: PRODUCT_ID,
      quantity: 8,
      deliveryLga: 'Abak',
      now: NOW,
    });

    expect(plan.isFullyMatched).toBe(true);
    expect(plan.requestedQuantity).toBe(8);
    expect(plan.allocatedQuantity).toBe(8);
    expect(plan.shortfallQuantity).toBe(0);
    expect(plan.estimatedTotalKobo).toBe(1_250_000);
    expect(plan.estimatedTotalNgn).toBe(12_500);
    expect(plan.currency).toBe('NGN');
    expect(plan.selectedBatches.map((batch) => [batch.batchId, batch.allocatedQuantity])).toEqual([
      ['batch-a-1', 2],
      ['batch-b-1', 5],
      ['batch-a-2', 1],
    ]);
    expect(plan.selectedBatches.map((batch) => batch.batchId)).not.toContain('batch-unverified');
    expect(plan.selectedBatches.map((batch) => batch.batchId)).not.toContain('batch-uncovered');
    expect(plan.selectedBatches.map((batch) => batch.batchId)).not.toContain('batch-flagged');
    expect(plan.selectedBatches.map((batch) => batch.batchId)).not.toContain('batch-expired');

    expect(plan.recommendedDistributors.map((distributor) => distributor.userId)).toEqual([
      A.userId,
      B.userId,
    ]);
    const first = plan.recommendedDistributors[0];
    expect(first.allocatedQuantity).toBe(3);
    expect(first.estimatedTotalKobo).toBe(750_000);
    expect(first.estimatedTotalNgn).toBe(7500);
    expect(first.batches.map((batch) => batch.batchId)).toEqual(['batch-a-1', 'batch-a-2']);
    expect(first.batches[0].transitAssessment).toEqual({
      estimatedTransitHours: 6,
      remainingAfterTransitHours: first.batches[0].hoursLeft - 6,
      transitWarning: 'NONE',
    });
    expect(first.batches[0].lineTotalNgn).toBe(5000);
    expect(first.batches[0].currency).toBe('NGN');
  });

  test('reports a shortfall when verified eligible stock is insufficient', () => {
    const plan = buildRetailRoutePlan(candidates(), {
      productId: PRODUCT_ID,
      quantity: 20,
      deliveryLga: 'Abak',
      now: NOW,
    });

    expect(plan.isFullyMatched).toBe(false);
    expect(plan.allocatedQuantity).toBe(10);
    expect(plan.shortfallQuantity).toBe(10);
    expect(plan.estimatedTotalKobo).toBe(1_750_000);
    expect(plan.estimatedTotalNgn).toBe(17_500);
    expect(plan.recommendedDistributors).toHaveLength(2);
  });

  test('never recommends an unverified distributor as a retail source', () => {
    const plan = buildRetailRoutePlan(
      [
        {
          batch: makeBatch({
            id: 'batch-pending',
            ownerId: PENDING.userId,
            quantityAvailable: 10,
            expiresAt: new Date('2026-12-23T00:00:00.000Z'),
          }),
          distributor: PENDING,
        },
      ],
      {
        productId: PRODUCT_ID,
        quantity: 2,
        deliveryLga: 'Abak',
        now: NOW,
      },
    );

    expect(plan.recommendedDistributors).toEqual([]);
    expect(plan.selectedBatches).toEqual([]);
    expect(plan.allocatedQuantity).toBe(0);
    expect(plan.shortfallQuantity).toBe(2);
    expect(plan.estimatedTotalKobo).toBe(0);
    expect(plan.estimatedTotalNgn).toBe(0);
  });

  test('excludes batches whose shelf life cannot survive transit to the delivery LGA', () => {
    const plan = buildRetailRoutePlan(
      [
        {
          batch: makeBatch({
            id: 'batch-too-far',
            ownerId: B.userId,
            lga: 'Eastern Obolo',
            quantityAvailable: 5,
            expiresAt: new Date('2026-12-20T10:00:00.000Z'),
          }),
          distributor: B,
        },
      ],
      {
        productId: PRODUCT_ID,
        quantity: 1,
        deliveryLga: 'Ini',
        now: NOW,
      },
    );

    expect(plan.recommendedDistributors).toEqual([]);
    expect(plan.selectedBatches).toEqual([]);
    expect(plan.shortfallQuantity).toBe(1);
  });
});
