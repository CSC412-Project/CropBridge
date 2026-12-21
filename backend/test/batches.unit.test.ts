import { describe, expect, test } from 'bun:test';
import {
  batchIdParamSchema,
  createBatchSchema,
  updateBatchSchema,
} from '../src/batches/batch.schemas';
import {
  mapBatchResponses,
  resolveBatchTimeline,
  toBatchResponse,
} from '../src/batches/batches.util';
import type { Batch } from '../src/db/schema';
import { MAX_BATCH_UNIT_PRICE_NGN, MAX_POSTGRES_INTEGER } from '../src/common/currency';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const SOURCE_BATCH_ID = '20000000-0000-4000-8000-000000000000';
const NOW = new Date('2026-12-20T06:00:00.000Z');

const BATCH_ROW: Batch = {
  id: BATCH_ID,
  productId: PRODUCT_ID,
  ownerId: 'seed-user-farmer-uyo',
  sourceBatchId: SOURCE_BATCH_ID,
  lga: 'Uyo',
  unit: 'bundle',
  quantityAvailable: 12,
  unitPriceKobo: 250_000,
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-22T00:00:00.000Z'),
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  updatedAt: new Date('2026-12-20T00:00:00.000Z'),
};

describe('batch schemas', () => {
  test('parse a valid create batch payload and trim unit', () => {
    const parsed = createBatchSchema.parse({
      productId: PRODUCT_ID,
      lga: 'Uyo',
      unit: '  bundle ',
      quantityAvailable: 25,
      unitPrice: 2500,
      harvestedAt: '2026-12-20T00:00:00.000Z',
      expiresAt: '2026-12-22T00:00:00.000Z',
    });

    expect(parsed.unit).toBe('bundle');
    expect(parsed.harvestedAt).toEqual(new Date('2026-12-20T00:00:00.000Z'));
    expect(parsed.expiresAt).toEqual(new Date('2026-12-22T00:00:00.000Z'));
  });

  test('accepts omitted harvest/expiry timestamps and converts kobo-friendly prices', () => {
    const parsed = createBatchSchema.parse({
      productId: PRODUCT_ID,
      lga: 'Ikot Ekpene',
      unit: 'basket',
      quantityAvailable: 5,
      unitPrice: 18.5,
    });

    expect(parsed.harvestedAt).toBeUndefined();
    expect(parsed.expiresAt).toBeUndefined();
  });

  test('rejects invalid create payloads', () => {
    const valid = {
      productId: PRODUCT_ID,
      lga: 'Uyo',
      unit: 'bundle',
      quantityAvailable: 10,
      unitPrice: 2500,
    };

    expect(createBatchSchema.safeParse({ ...valid, lga: 'Lagos' }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, productId: 'not-a-uuid' }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, unit: '   ' }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, quantityAvailable: 0 }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, quantityAvailable: 1.5 }).success).toBe(false);
    expect(
      createBatchSchema.safeParse({ ...valid, quantityAvailable: MAX_POSTGRES_INTEGER + 1 })
        .success,
    ).toBe(false);
    expect(
      createBatchSchema.safeParse({ ...valid, unitPrice: MAX_BATCH_UNIT_PRICE_NGN + 0.01 }).success,
    ).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, unitPrice: 0 }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, unitPrice: -10 }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, unitPrice: 0.001 }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, harvestedAt: 'not-a-date' }).success).toBe(
      false,
    );
    expect(
      createBatchSchema.safeParse({
        ...valid,
        harvestedAt: '2026-12-22T00:00:00.000Z',
        expiresAt: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      createBatchSchema.safeParse({
        ...valid,
        harvestedAt: '2026-12-22T00:00:00.000Z',
        expiresAt: '2026-12-22T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, lga: undefined }).success).toBe(false);
    expect(createBatchSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
  });

  test('update schema allows only unitPrice and/or quantityAvailable', () => {
    expect(updateBatchSchema.parse({ unitPrice: 3000 })).toEqual({ unitPrice: 3000 });
    expect(updateBatchSchema.parse({ quantityAvailable: 0 })).toEqual({ quantityAvailable: 0 });
    expect(updateBatchSchema.parse({ unitPrice: 1.25, quantityAvailable: 4 })).toEqual({
      unitPrice: 1.25,
      quantityAvailable: 4,
    });

    expect(updateBatchSchema.safeParse({}).success).toBe(false);
    expect(updateBatchSchema.safeParse({ unitPrice: 0 }).success).toBe(false);
    expect(updateBatchSchema.safeParse({ quantityAvailable: -1 }).success).toBe(false);
    expect(updateBatchSchema.safeParse({ quantityAvailable: 2.5 }).success).toBe(false);
    expect(updateBatchSchema.safeParse({ harvestedAt: '2026-12-20T00:00:00.000Z' }).success).toBe(
      false,
    );
    expect(updateBatchSchema.safeParse({ expiresAt: '2026-12-22T00:00:00.000Z' }).success).toBe(
      false,
    );
    expect(
      updateBatchSchema.safeParse({
        unitPrice: 3000,
        harvestedAt: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(updateBatchSchema.safeParse({ lga: 'Uyo', unitPrice: 3000 }).success).toBe(false);
    expect(updateBatchSchema.safeParse({ sourceBatchId: SOURCE_BATCH_ID }).success).toBe(false);
  });

  test('validates UUID route params', () => {
    expect(batchIdParamSchema.parse({ id: BATCH_ID }).id).toBe(BATCH_ID);
    expect(batchIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });
});

describe('resolveBatchTimeline', () => {
  test('defaults harvestedAt to now and expiresAt from product shelf life', () => {
    const timeline = resolveBatchTimeline({}, 48, NOW);
    expect(timeline.harvestedAt).toEqual(NOW);
    expect(timeline.expiresAt).toEqual(new Date('2026-12-22T06:00:00.000Z'));
  });

  test('defaults expiry relative to an explicit harvestedAt', () => {
    const harvestedAt = new Date('2026-12-20T00:00:00.000Z');
    const timeline = resolveBatchTimeline({ harvestedAt }, 36, NOW);
    expect(timeline.harvestedAt).toEqual(harvestedAt);
    expect(timeline.expiresAt).toEqual(new Date('2026-12-21T12:00:00.000Z'));
  });

  test('preserves an explicit future expiresAt', () => {
    const harvestedAt = new Date('2026-12-19T00:00:00.000Z');
    const expiresAt = new Date('2026-12-23T00:00:00.000Z');
    expect(resolveBatchTimeline({ harvestedAt, expiresAt }, 48, NOW)).toEqual({
      harvestedAt,
      expiresAt,
    });
  });

  test('rejects expiry that is not after harvest or is in the past', () => {
    expect(() =>
      resolveBatchTimeline(
        {
          harvestedAt: new Date('2026-12-21T00:00:00.000Z'),
          expiresAt: new Date('2026-12-20T00:00:00.000Z'),
        },
        48,
        NOW,
      ),
    ).toThrow('expiresAt must be after harvestedAt');

    expect(() =>
      resolveBatchTimeline(
        {
          harvestedAt: new Date('2026-12-19T00:00:00.000Z'),
          expiresAt: new Date('2026-12-20T00:00:00.000Z'),
        },
        48,
        NOW,
      ),
    ).toThrow('expiresAt must not be in the past');

    expect(() =>
      resolveBatchTimeline(
        {
          harvestedAt: new Date('2026-12-19T00:00:00.000Z'),
          expiresAt: NOW,
        },
        48,
        NOW,
      ),
    ).toThrow('expiresAt must not be in the past');
  });

  test('rejects invalid product shelf life', () => {
    expect(() => resolveBatchTimeline({}, 0, NOW)).toThrow(
      'defaultShelfLifeHours must be a positive number',
    );
  });
});

describe('batch response mapping', () => {
  test('maps batch rows with sourceBatchId and compute-on-read freshness', () => {
    const mapped = toBatchResponse(BATCH_ROW, {
      now: NOW,
      thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
    });

    expect(mapped.id).toBe(BATCH_ID);
    expect(mapped.productId).toBe(PRODUCT_ID);
    expect(mapped.ownerId).toBe(BATCH_ROW.ownerId);
    expect(mapped.sourceBatchId).toBe(SOURCE_BATCH_ID);
    expect(mapped.lga).toBe('Uyo');
    expect(mapped.unit).toBe('bundle');
    expect(mapped.quantityAvailable).toBe(12);
    expect(mapped.harvestedAt).toEqual(BATCH_ROW.harvestedAt);
    expect(mapped.expiresAt).toEqual(BATCH_ROW.expiresAt);
    expect(mapped.hoursLeft).toBe(42);
    expect(mapped.freshnessStatus).toBe('EXPIRING_SOON');
    expect(mapped.discountPercent).toBe(20);
    expect(mapped.unitPriceKobo).toBe(250_000);
    expect(mapped.effectiveUnitPriceKobo).toBe(200_000);
    expect(mapped.unitPrice).toBe(2500);
    expect(mapped.effectiveUnitPrice).toBe(2000);
    expect(mapped.currency).toBe('NGN');
    expect(mapped.isBuyable).toBe(true);
    expect(mapped.createdAt).toEqual(BATCH_ROW.createdAt);
    expect(mapped.updatedAt).toEqual(BATCH_ROW.updatedAt);
  });

  test('marks expired and sold-out batches as not buyable', () => {
    const expiredRow: Batch = {
      ...BATCH_ROW,
      expiresAt: new Date('2026-12-20T05:00:00.000Z'),
    };
    const soldOutRow: Batch = {
      ...BATCH_ROW,
      quantityAvailable: 0,
    };

    const expired = toBatchResponse(expiredRow, {
      now: NOW,
      thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
    });
    expect(expired.freshnessStatus).toBe('EXPIRED');
    expect(expired.discountPercent).toBe(0);
    expect(expired.hoursLeft).toBeLessThanOrEqual(0);
    expect(expired.isBuyable).toBe(false);

    const soldOut = toBatchResponse(soldOutRow, {
      now: NOW,
      thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
    });
    expect(soldOut.freshnessStatus).toBe('EXPIRING_SOON');
    expect(soldOut.discountPercent).toBe(20);
    expect(soldOut.isBuyable).toBe(false);
  });

  test('maps lists with expired history preserved', () => {
    const expiredRow: Batch = {
      ...BATCH_ROW,
      id: '20000000-0000-4000-8000-000000000002',
      expiresAt: new Date('2026-12-20T00:00:00.000Z'),
    };
    const mapped = mapBatchResponses([BATCH_ROW, expiredRow], NOW);
    expect(mapped).toHaveLength(2);
    expect(mapped[0].freshnessStatus).toBe('EXPIRING_SOON');
    expect(mapped[1].freshnessStatus).toBe('EXPIRED');
  });
});
