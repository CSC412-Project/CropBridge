import { describe, expect, test } from 'bun:test';
import { createProcurementMatchSchema } from '../src/procurement/procurement.schemas';
import { ProcurementService } from '../src/procurement/procurement.service';
import {
  buildProcurementPlan,
  type ProcurementCandidateRow,
} from '../src/procurement/procurement.util';
import type { Batch } from '../src/db/schema';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-20T00:00:00.000Z');

function makeBatch(overrides: Partial<Batch> & { id: string }): Batch {
  return {
    id: overrides.id,
    productId: PRODUCT_ID,
    ownerId: 'seed-user-farmer-uyo',
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'basket',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: new Date('2026-12-19T00:00:00.000Z'),
    expiresAt: new Date('2026-12-23T00:00:00.000Z'),
    createdAt: new Date('2026-12-19T00:00:00.000Z'),
    updatedAt: new Date('2026-12-19T00:00:00.000Z'),
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'AMBIENT',
    actualStorage: null,
    pickupWindowStart: null,
    pickupWindowEnd: null,
    ...overrides,
  };
}

function makeCandidate(batch: Batch, farmerName = 'Emem Bassey'): ProcurementCandidateRow {
  return { batch, farmerName };
}

const BASE_OPTIONS = {
  productId: PRODUCT_ID,
  quantityNeeded: 10,
  targetLgas: ['Uyo', 'Eket'],
  distributorLga: 'Uyo',
  coverageLgas: ['Uyo', 'Eket'],
  now: NOW,
  thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
};

describe('procurement match schema', () => {
  test('accepts valid requests and optional targeting fields', () => {
    expect(
      createProcurementMatchSchema.parse({
        productId: PRODUCT_ID,
        quantityNeeded: 20,
      }),
    ).toEqual({ productId: PRODUCT_ID, quantityNeeded: 20 });

    expect(
      createProcurementMatchSchema.parse({
        productId: PRODUCT_ID,
        quantityNeeded: 5,
        targetLgas: ['Uyo', 'Ikot Ekpene'],
        maxUnitPrice: 2500,
        requiredStorage: 'COOL_ROOM',
      }),
    ).toEqual({
      productId: PRODUCT_ID,
      quantityNeeded: 5,
      targetLgas: ['Uyo', 'Ikot Ekpene'],
      maxUnitPrice: 2500,
      requiredStorage: 'COOL_ROOM',
    });
  });

  test('rejects invalid quantities, LGAs, duplicate target LGAs and storage', () => {
    const valid = { productId: PRODUCT_ID, quantityNeeded: 5 };
    expect(createProcurementMatchSchema.safeParse({ ...valid, quantityNeeded: 0 }).success).toBe(
      false,
    );
    expect(createProcurementMatchSchema.safeParse({ ...valid, quantityNeeded: 2.5 }).success).toBe(
      false,
    );
    expect(createProcurementMatchSchema.safeParse({ ...valid, productId: 'nope' }).success).toBe(
      false,
    );
    expect(
      createProcurementMatchSchema.safeParse({ ...valid, targetLgas: ['Lagos'] }).success,
    ).toBe(false);
    expect(
      createProcurementMatchSchema.safeParse({ ...valid, targetLgas: ['Uyo', 'Uyo'] }).success,
    ).toBe(false);
    expect(createProcurementMatchSchema.safeParse({ ...valid, targetLgas: [] }).success).toBe(
      false,
    );
    expect(
      createProcurementMatchSchema.safeParse({ ...valid, requiredStorage: 'FROZEN' }).success,
    ).toBe(false);
    expect(createProcurementMatchSchema.safeParse({ ...valid, maxUnitPrice: 0 }).success).toBe(
      false,
    );
    expect(createProcurementMatchSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
  });
});

describe('FEFO multi-farmer allocation matcher', () => {
  test('fully matches from the soonest-expiring batch and computes NGN totals', () => {
    const batch = makeBatch({
      id: 'batch-early',
      expiresAt: new Date('2026-12-21T00:00:00.000Z'),
      quantityAvailable: 12,
    });

    const plan = buildProcurementPlan([makeCandidate(batch)], {
      ...BASE_OPTIONS,
      quantityNeeded: 10,
    });

    expect(plan.requestedQuantity).toBe(10);
    expect(plan.allocatedQuantity).toBe(10);
    expect(plan.shortfallQuantity).toBe(0);
    expect(plan.isFullyMatched).toBe(true);
    expect(plan.currency).toBe('NGN');
    expect(plan.allocations).toHaveLength(1);
    expect(plan.allocations[0]?.batchId).toBe('batch-early');
    expect(plan.allocations[0]?.quantity).toBe(10);
    expect(plan.allocations[0]?.allocatedQuantity).toBe(10);
    expect(plan.allocations[0]?.discountPercent).toBe(20);
    expect(plan.allocations[0]?.effectiveUnitPriceKobo).toBe(200_000);
    expect(plan.allocations[0]?.effectiveUnitPrice).toBe(2000);
    expect(plan.allocations[0]?.lineTotalNgn).toBe(20_000);
    expect(plan.estimatedTotalNgn).toBe(20_000);
    expect(plan.allocations[0]?.transitAssessment.estimatedTransitHours).toBe(1);
  });

  test('splits allocation across multiple farmers in FEFO order', () => {
    const earlier = makeBatch({
      id: 'batch-1',
      ownerId: 'farmer-1',
      lga: 'Uyo',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-21T00:00:00.000Z'),
    });
    const later = makeBatch({
      id: 'batch-2',
      ownerId: 'farmer-2',
      lga: 'Uyo',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-23T00:00:00.000Z'),
    });

    const plan = buildProcurementPlan(
      [makeCandidate(later, 'Aniekan Udo'), makeCandidate(earlier, 'Emem Bassey')],
      { ...BASE_OPTIONS, quantityNeeded: 15 },
    );

    expect(plan.isFullyMatched).toBe(true);
    expect(plan.allocations.map((item) => [item.batchId, item.quantity])).toEqual([
      ['batch-1', 10],
      ['batch-2', 5],
    ]);
    // batch-1 is expiring soon (20% off) and batch-2 is fresh.
    expect(plan.estimatedTotalNgn).toBe(10 * 2000 + 5 * 2500);
  });

  test('reports shortfall when eligible stock is insufficient', () => {
    const batch = makeBatch({ id: 'batch-only', quantityAvailable: 4 });
    const plan = buildProcurementPlan([makeCandidate(batch)], {
      ...BASE_OPTIONS,
      quantityNeeded: 10,
    });

    expect(plan.requestedQuantity).toBe(10);
    expect(plan.allocatedQuantity).toBe(4);
    expect(plan.shortfallQuantity).toBe(6);
    expect(plan.isFullyMatched).toBe(false);
    expect(plan.estimatedTotalNgn).toBe(4 * 2500);
  });

  test('excludes expired, flagged, out-of-stock, wrong-product, wrong-LGA, storage and price mismatches', () => {
    const eligible = makeBatch({
      id: 'batch-eligible',
      storageNeeds: 'CHILLED',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-23T00:00:00.000Z'),
    });
    const expired = makeBatch({
      id: 'batch-expired',
      expiresAt: new Date('2026-12-19T23:00:00.000Z'),
    });
    const flagged = makeBatch({ id: 'batch-flagged', isFlagged: true });
    const soldOut = makeBatch({ id: 'batch-soldout', quantityAvailable: 0 });
    const wrongProduct = makeBatch({
      id: 'batch-wrong-product',
      productId: '10000000-0000-4000-8000-000000000002',
    });
    const wrongLga = makeBatch({ id: 'batch-wrong-lga', lga: 'Abak' });
    const wrongStorage = makeBatch({ id: 'batch-wrong-storage', storageNeeds: 'AMBIENT' });
    const tooExpensive = makeBatch({
      id: 'batch-pricey',
      unitPriceKobo: 500_000,
      storageNeeds: 'CHILLED',
    });

    const plan = buildProcurementPlan(
      [
        makeCandidate(eligible),
        makeCandidate(expired),
        makeCandidate(flagged),
        makeCandidate(soldOut),
        makeCandidate(wrongProduct),
        makeCandidate(wrongLga),
        makeCandidate(wrongStorage),
        makeCandidate(tooExpensive),
      ],
      {
        ...BASE_OPTIONS,
        quantityNeeded: 10,
        requiredStorage: 'CHILLED',
        maxUnitPrice: 2500,
      },
    );

    expect(plan.allocations.map((item) => item.batchId)).toEqual(['batch-eligible']);
    expect(plan.isFullyMatched).toBe(true);
  });

  test('prioritizes batches that survive transit, then same/covered LGA, then soonest expiry', () => {
    const nonViable = makeBatch({
      id: 'batch-nonviable',
      lga: 'Uyo',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-20T01:00:00.000Z'),
    });
    const viableCovered = makeBatch({
      id: 'batch-covered',
      lga: 'Uyo',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-22T00:00:00.000Z'),
    });
    const viableSameLga = makeBatch({
      id: 'batch-same',
      lga: 'Eket',
      quantityAvailable: 10,
      expiresAt: new Date('2026-12-24T00:00:00.000Z'),
    });

    const plan = buildProcurementPlan(
      [makeCandidate(nonViable), makeCandidate(viableCovered), makeCandidate(viableSameLga)],
      {
        ...BASE_OPTIONS,
        quantityNeeded: 25,
        targetLgas: ['Uyo', 'Eket'],
        distributorLga: 'Eket',
        coverageLgas: ['Eket', 'Uyo'],
      },
    );

    expect(plan.allocations.map((item) => item.batchId)).toEqual([
      'batch-same',
      'batch-covered',
      'batch-nonviable',
    ]);
    expect(plan.allocations[2]?.transitAssessment.transitWarning).toBe('EXCEEDS_SHELF_LIFE');
  });
});

describe('ProcurementService targetLgas defaulting', () => {
  test('defaults targetLgas to distributor coverage LGAs plus home LGA', async () => {
    const futureExpiry = new Date(Date.now() + 72 * 3_600_000);
    const recentHarvest = new Date(Date.now() - 3_600_000);
    const ekettBatch = makeBatch({
      id: 'batch-eket',
      lga: 'Eket',
      quantityAvailable: 10,
      harvestedAt: recentHarvest,
      expiresAt: futureExpiry,
    });
    const uyoBatch = makeBatch({
      id: 'batch-uyo',
      lga: 'Uyo',
      quantityAvailable: 10,
      harvestedAt: recentHarvest,
      expiresAt: futureExpiry,
    });
    const abakBatch = makeBatch({
      id: 'batch-abak',
      lga: 'Abak',
      quantityAvailable: 10,
      harvestedAt: recentHarvest,
      expiresAt: futureExpiry,
    });

    let capturedSince: Date | undefined;
    const service = new ProcurementService(
      {
        async findVerifiedFarmerCandidates() {
          return [
            makeCandidate(ekettBatch, 'Eket Farmer'),
            makeCandidate(uyoBatch, 'Uyo Farmer'),
            makeCandidate(abakBatch, 'Abak Farmer'),
          ];
        },
      } as never,
      {
        async findRecentBreachCountsByBatchIds(_ids: readonly string[], since: Date) {
          capturedSince = since;
          return new Map();
        },
      } as never,
      {
        async findByUserId() {
          return {
            userId: 'distributor-1',
            coverageLgas: ['Ikot Ekpene', 'Uyo'],
          };
        },
      } as never,
    );

    const plan = await service.match(
      { id: 'distributor-1', lga: 'Eket' },
      { productId: PRODUCT_ID, quantityNeeded: 15 },
    );

    expect(plan.allocations.map((item) => item.batchId).sort()).toEqual([
      'batch-eket',
      'batch-uyo',
    ]);
    expect(capturedSince).toBeInstanceOf(Date);
  });
});
