import { describe, expect, test } from 'bun:test';
import type { Batch } from '../src/db/schema';
import type { FreshnessThresholds } from '../src/batches/freshness.util';
import {
  buildExpiringAlerts,
  toExpiringAlertBatch,
  type AlertBatchRow,
} from '../src/alerts/alerts.util';

const NOW = new Date('2026-12-21T00:00:00.000Z');
const HOUR = 3_600_000;
const OWNER_ID = 'seed-user-farmer-uyo';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';

function makeRow(
  id: string,
  expiresInHours: number,
  overrides: Partial<Batch> = {},
): AlertBatchRow {
  const batch: Batch = {
    id,
    productId: PRODUCT_ID,
    ownerId: OWNER_ID,
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'bundle',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: new Date(NOW.getTime() - 24 * HOUR),
    expiresAt: new Date(NOW.getTime() + expiresInHours * HOUR),
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
  return { batch, productName: 'Afang', productLocalName: 'Afang' };
}

const THRESHOLDS: Partial<FreshnessThresholds> = {
  expiringSoonHours: 48,
  expiringDiscountPercent: 20,
};

describe('buildExpiringAlerts', () => {
  test('classifies fresh, expiring soon and expired batches with counts', () => {
    const result = buildExpiringAlerts(
      [makeRow('batch-fresh', 72), makeRow('batch-expiring', 12), makeRow('batch-expired', -5)],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(result.expiringSoonCount).toBe(1);
    expect(result.expiredCount).toBe(1);
    expect(result.expiringSoon.map((batch) => batch.id)).toEqual(['batch-expiring']);
    expect(result.expired.map((batch) => batch.id)).toEqual(['batch-expired']);
    expect(result.expiringSoon[0]).toMatchObject({
      freshnessStatus: 'EXPIRING_SOON',
      discountPercent: 20,
      effectiveUnitPriceKobo: 200_000,
      effectiveUnitPrice: 2000,
      currency: 'NGN',
      productName: 'Afang',
    });
    expect(result.expired[0]).toMatchObject({
      freshnessStatus: 'EXPIRED',
      discountPercent: 0,
      isBuyable: false,
      hoursLeft: -5,
    });
  });

  test('handles the 48h boundary exactly as FRESH versus EXPIRING_SOON', () => {
    const result = buildExpiringAlerts([makeRow('exactly-48', 48), makeRow('just-over-48', 48.1)], {
      now: NOW,
      thresholds: THRESHOLDS,
    });

    expect(result.expiringSoon.map((batch) => batch.id)).toEqual(['exactly-48']);
    expect(result.expiringSoonCount).toBe(1);
    expect(result.expiredCount).toBe(0);
  });

  test('omits sold-out batches even when expired or expiring soon', () => {
    const result = buildExpiringAlerts(
      [
        makeRow('sold-out-expiring', 12, { quantityAvailable: 0 }),
        makeRow('sold-out-expired', -1, { quantityAvailable: 0 }),
        makeRow('in-stock-expiring', 24),
      ],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(result.expiringSoon.map((batch) => batch.id)).toEqual(['in-stock-expiring']);
    expect(result.expiredCount).toBe(0);
  });

  test('orders expiring soon by most urgent first and expired by most recent first', () => {
    const result = buildExpiringAlerts(
      [
        makeRow('expiring-later', 30),
        makeRow('expiring-sooner', 6),
        makeRow('expired-older', -10),
        makeRow('expired-recent', -1),
      ],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(result.expiringSoon.map((batch) => batch.id)).toEqual([
      'expiring-sooner',
      'expiring-later',
    ]);
    expect(result.expired.map((batch) => batch.id)).toEqual(['expired-recent', 'expired-older']);
  });

  test('returns empty arrays and zero counts for no rows', () => {
    expect(buildExpiringAlerts([], { now: NOW, thresholds: THRESHOLDS })).toEqual({
      expiringSoonCount: 0,
      expiredCount: 0,
      temperatureBreachCount: 0,
      expiringSoon: [],
      expired: [],
      breachedBatches: [],
    });
  });

  test('escalates spoilage risk for recent temperature breaches and reports breached batches', () => {
    const result = buildExpiringAlerts(
      [
        { ...makeRow('fresh-breached', 72), temperatureBreachCount: 1 },
        { ...makeRow('expiring-breached', 12), temperatureBreachCount: 2 },
        makeRow('clean', 72),
      ],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(result.temperatureBreachCount).toBe(3);
    expect(result.breachedBatches.map((batch) => batch.id)).toEqual([
      'expiring-breached',
      'fresh-breached',
    ]);
    expect(result.breachedBatches.find((batch) => batch.id === 'fresh-breached')).toMatchObject({
      freshnessStatus: 'FRESH',
      spoilageRisk: 'MEDIUM',
      dispatchPriority: 'PRIORITY',
      temperatureBreachCount: 1,
    });
    expect(result.expiringSoon[0]).toMatchObject({
      id: 'expiring-breached',
      spoilageRisk: 'CRITICAL',
      dispatchPriority: 'DO_NOT_DISPATCH',
      temperatureBreachCount: 2,
    });
  });

  test('honours custom thresholds and maps product context', () => {
    const row = makeRow('threshold-check', 30);
    const alert = toExpiringAlertBatch(row, {
      now: NOW,
      thresholds: { expiringSoonHours: 24, expiringDiscountPercent: 10 },
    });
    expect(alert.freshnessStatus).toBe('FRESH');
    expect(alert.discountPercent).toBe(0);
    expect(alert.productLocalName).toBe('Afang');

    const result = buildExpiringAlerts([row], {
      now: NOW,
      thresholds: { expiringSoonHours: 24, expiringDiscountPercent: 10 },
    });
    expect(result.expiringSoonCount).toBe(0);
  });
});
