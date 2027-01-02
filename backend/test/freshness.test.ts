import { afterEach, describe, expect, test } from 'bun:test';
import {
  type BatchFreshnessInput,
  computeBatchFreshness,
  computeDiscountPercent,
  computeEffectiveUnitPriceKobo,
  computeHoursLeft,
  escalateSpoilageRisk,
  getFreshnessStatus,
  resolveFreshnessThresholds,
  resolveRecentBreachWindowStart,
} from '../src/batches/freshness.util';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const HOUR_MS = 3_600_000;
const ORIGINAL_ENV = {
  EXPIRING_SOON_HOURS: process.env.EXPIRING_SOON_HOURS,
  EXPIRING_DISCOUNT_PERCENT: process.env.EXPIRING_DISCOUNT_PERCENT,
};

function expiresInHours(hours: number): Date {
  return new Date(NOW.getTime() + hours * HOUR_MS);
}

function batchInput(overrides: Partial<BatchFreshnessInput> = {}): BatchFreshnessInput {
  return {
    unitPriceKobo: 250_000,
    expiresAt: expiresInHours(72),
    quantityAvailable: 10,
    ...overrides,
  };
}

afterEach(() => {
  if (ORIGINAL_ENV.EXPIRING_SOON_HOURS === undefined) {
    delete process.env.EXPIRING_SOON_HOURS;
  } else {
    process.env.EXPIRING_SOON_HOURS = ORIGINAL_ENV.EXPIRING_SOON_HOURS;
  }
  if (ORIGINAL_ENV.EXPIRING_DISCOUNT_PERCENT === undefined) {
    delete process.env.EXPIRING_DISCOUNT_PERCENT;
  } else {
    process.env.EXPIRING_DISCOUNT_PERCENT = ORIGINAL_ENV.EXPIRING_DISCOUNT_PERCENT;
  }
});

describe('computeHoursLeft', () => {
  test('computes hours rounded to one decimal place', () => {
    expect(computeHoursLeft(expiresInHours(72), NOW)).toBe(72);
    expect(computeHoursLeft(expiresInHours(48.1), NOW)).toBe(48.1);
    expect(computeHoursLeft(expiresInHours(48), NOW)).toBe(48);
    expect(computeHoursLeft(expiresInHours(12), NOW)).toBe(12);
    expect(computeHoursLeft(expiresInHours(1.26), NOW)).toBe(1.3);
    expect(computeHoursLeft(expiresInHours(0.04), NOW)).toBe(0);
    expect(computeHoursLeft(expiresInHours(0), NOW)).toBe(0);
    expect(computeHoursLeft(expiresInHours(-5), NOW)).toBe(-5);
  });

  test('normalizes negative zero to zero', () => {
    expect(computeHoursLeft(expiresInHours(-0.01), NOW)).toBe(0);
    expect(Object.is(computeHoursLeft(expiresInHours(-0.01), NOW), -0)).toBe(false);
  });

  test('defaults now to the current clock', () => {
    const before = Date.now();
    const hours = computeHoursLeft(new Date(before + 24 * HOUR_MS));
    expect(hours).toBeGreaterThanOrEqual(23.9);
    expect(hours).toBeLessThanOrEqual(24.1);
  });

  test('rejects invalid dates', () => {
    expect(() => computeHoursLeft(new Date('not-a-date'), NOW)).toThrow(/valid dates/);
    expect(() => computeHoursLeft(expiresInHours(12), new Date('bad'))).toThrow(/valid dates/);
  });
});

describe('freshness status boundaries', () => {
  const thresholds = { expiringSoonHours: 48 };

  test('classifies FRESH above the expiring-soon threshold', () => {
    expect(getFreshnessStatus(72, thresholds)).toBe('FRESH');
    expect(getFreshnessStatus(48.1, thresholds)).toBe('FRESH');
  });

  test('classifies EXPIRING_SOON at and below the threshold while positive', () => {
    expect(getFreshnessStatus(48, thresholds)).toBe('EXPIRING_SOON');
    expect(getFreshnessStatus(12, thresholds)).toBe('EXPIRING_SOON');
    expect(getFreshnessStatus(0.1, thresholds)).toBe('EXPIRING_SOON');
  });

  test('classifies EXPIRED at zero or negative hours', () => {
    expect(getFreshnessStatus(0, thresholds)).toBe('EXPIRED');
    expect(getFreshnessStatus(-5, thresholds)).toBe('EXPIRED');
  });

  test('uses configurable thresholds', () => {
    expect(getFreshnessStatus(24, { expiringSoonHours: 12 })).toBe('FRESH');
    expect(getFreshnessStatus(12, { expiringSoonHours: 12 })).toBe('EXPIRING_SOON');
  });
});

describe('discount & effective pricing', () => {
  test('applies 20% discount only to EXPIRING_SOON batches', () => {
    const thresholds = { expiringDiscountPercent: 20 };
    expect(computeDiscountPercent('EXPIRING_SOON', thresholds)).toBe(20);
    expect(computeDiscountPercent('FRESH', thresholds)).toBe(0);
    expect(computeDiscountPercent('EXPIRED', thresholds)).toBe(0);
  });

  test('computes effective unit price kobo with integer rounding', () => {
    expect(computeEffectiveUnitPriceKobo(250_000, 0)).toBe(250_000);
    expect(computeEffectiveUnitPriceKobo(250_000, 20)).toBe(200_000);
    expect(computeEffectiveUnitPriceKobo(100_001, 20)).toBe(80_001);
    expect(computeEffectiveUnitPriceKobo(101, 20)).toBe(81);
    expect(computeEffectiveUnitPriceKobo(250_000, 100)).toBe(0);
  });

  test('rejects invalid price and discount inputs', () => {
    expect(() => computeEffectiveUnitPriceKobo(-1, 20)).toThrow(/unitPriceKobo/);
    expect(() => computeEffectiveUnitPriceKobo(Number.NaN, 20)).toThrow(/unitPriceKobo/);
    expect(() => computeEffectiveUnitPriceKobo(1000, -1)).toThrow(/discountPercent/);
    expect(() => computeEffectiveUnitPriceKobo(1000, 101)).toThrow(/discountPercent/);
  });
});

describe('computeBatchFreshness', () => {
  test('returns full raw JSON shape for a FRESH batch', () => {
    expect(computeBatchFreshness(batchInput(), NOW)).toEqual({
      hoursLeft: 72,
      freshnessStatus: 'FRESH',
      discountPercent: 0,
      unitPriceKobo: 250_000,
      effectiveUnitPriceKobo: 250_000,
      unitPrice: 2500,
      effectiveUnitPrice: 2500,
      currency: 'NGN',
      isBuyable: true,
      freshnessScore: 75,
      spoilageRisk: 'LOW',
      dispatchPriority: 'NORMAL',
    });
  });

  test('applies 20% auto-markdown for a 12h EXPIRING_SOON batch', () => {
    expect(
      computeBatchFreshness(
        batchInput({ expiresAt: expiresInHours(12), unitPriceKobo: 250_000 }),
        NOW,
      ),
    ).toEqual({
      hoursLeft: 12,
      freshnessStatus: 'EXPIRING_SOON',
      discountPercent: 20,
      unitPriceKobo: 250_000,
      effectiveUnitPriceKobo: 200_000,
      unitPrice: 2500,
      effectiveUnitPrice: 2000,
      currency: 'NGN',
      isBuyable: true,
      freshnessScore: 88,
      spoilageRisk: 'HIGH',
      dispatchPriority: 'URGENT',
    });
  });

  test('treats exactly 48.0h as EXPIRING_SOON and 48.1h as FRESH', () => {
    const atBoundary = computeBatchFreshness(batchInput({ expiresAt: expiresInHours(48.0) }), NOW);
    expect(atBoundary.hoursLeft).toBe(48);
    expect(atBoundary.freshnessStatus).toBe('EXPIRING_SOON');
    expect(atBoundary.discountPercent).toBe(20);
    expect(atBoundary.effectiveUnitPrice).toBe(2000);

    const justFresh = computeBatchFreshness(batchInput({ expiresAt: expiresInHours(48.1) }), NOW);
    expect(justFresh.hoursLeft).toBe(48.1);
    expect(justFresh.freshnessStatus).toBe('FRESH');
    expect(justFresh.discountPercent).toBe(0);
    expect(justFresh.effectiveUnitPrice).toBe(2500);
  });

  test('uses exact expiry and threshold boundaries before rounding displayed hours', () => {
    const almostExpired = computeBatchFreshness(
      batchInput({ expiresAt: new Date(NOW.getTime() + 2 * 60_000) }),
      NOW,
    );
    expect(almostExpired.hoursLeft).toBe(0);
    expect(almostExpired.freshnessStatus).toBe('EXPIRING_SOON');
    expect(almostExpired.isBuyable).toBe(true);

    const justBeyondThreshold = computeBatchFreshness(
      batchInput({ expiresAt: new Date(NOW.getTime() + 48 * HOUR_MS + 60_000) }),
      NOW,
    );
    expect(justBeyondThreshold.hoursLeft).toBe(48);
    expect(justBeyondThreshold.freshnessStatus).toBe('FRESH');
    expect(justBeyondThreshold.discountPercent).toBe(0);
  });

  test('marks 0h and -5h batches EXPIRED, not buyable, and undiscounted', () => {
    for (const [hours, expected] of [
      [0, 0],
      [-5, -5],
    ] as const) {
      const result = computeBatchFreshness(
        batchInput({ expiresAt: expiresInHours(hours), quantityAvailable: 5 }),
        NOW,
      );
      expect(result.hoursLeft).toBe(expected);
      expect(result.freshnessStatus).toBe('EXPIRED');
      expect(result.discountPercent).toBe(0);
      expect(result.effectiveUnitPriceKobo).toBe(250_000);
      expect(result.isBuyable).toBe(false);
    }
  });

  test('zero-quantity batches are never buyable even when fresh', () => {
    const result = computeBatchFreshness(
      batchInput({ quantityAvailable: 0, expiresAt: expiresInHours(72) }),
      NOW,
    );
    expect(result.freshnessStatus).toBe('FRESH');
    expect(result.hoursLeft).toBe(72);
    expect(result.isBuyable).toBe(false);
  });

  test('negative quantity is not buyable', () => {
    const result = computeBatchFreshness(batchInput({ quantityAvailable: -1 }), NOW);
    expect(result.isBuyable).toBe(false);
  });

  test('supports injected threshold overrides', () => {
    const result = computeBatchFreshness(
      batchInput({
        expiresAt: expiresInHours(24),
        unitPriceKobo: 150_000,
        quantityAvailable: 3,
      }),
      NOW,
      { expiringSoonHours: 24, expiringDiscountPercent: 10 },
    );
    expect(result.hoursLeft).toBe(24);
    expect(result.freshnessStatus).toBe('EXPIRING_SOON');
    expect(result.discountPercent).toBe(10);
    expect(result.effectiveUnitPriceKobo).toBe(135_000);
    expect(result.effectiveUnitPrice).toBe(1350);
  });

  test('reads thresholds from env configuration when not overridden', () => {
    process.env.EXPIRING_SOON_HOURS = '24';
    process.env.EXPIRING_DISCOUNT_PERCENT = '15';

    const result = computeBatchFreshness(
      batchInput({ expiresAt: expiresInHours(24), unitPriceKobo: 100_000 }),
      NOW,
    );
    expect(result.freshnessStatus).toBe('EXPIRING_SOON');
    expect(result.discountPercent).toBe(15);
    expect(result.effectiveUnitPriceKobo).toBe(85_000);
    expect(result.effectiveUnitPrice).toBe(850);
  });

  test('resolveFreshnessThresholds falls back to defaults', () => {
    delete process.env.EXPIRING_SOON_HOURS;
    delete process.env.EXPIRING_DISCOUNT_PERCENT;
    expect(resolveFreshnessThresholds()).toEqual({
      expiringSoonHours: 48,
      expiringDiscountPercent: 20,
    });
  });

  test('resolveFreshnessThresholds validates overrides', () => {
    expect(() => resolveFreshnessThresholds({ expiringSoonHours: 0 })).toThrow(/expiringSoonHours/);
    expect(() => resolveFreshnessThresholds({ expiringDiscountPercent: 101 })).toThrow(
      /expiringDiscountPercent/,
    );
    expect(() => resolveFreshnessThresholds({ expiringDiscountPercent: 12.5 })).toThrow(
      /expiringDiscountPercent/,
    );
  });
});

describe('temperature breach spoilage escalation', () => {
  test('escalates risk by one tier per breach up to two tiers, preserving EXPIRED', () => {
    expect(escalateSpoilageRisk('LOW', 0)).toBe('LOW');
    expect(escalateSpoilageRisk('LOW', 1)).toBe('MEDIUM');
    expect(escalateSpoilageRisk('LOW', 2)).toBe('HIGH');
    expect(escalateSpoilageRisk('LOW', 5)).toBe('HIGH');
    expect(escalateSpoilageRisk('HIGH', 1)).toBe('CRITICAL');
    expect(escalateSpoilageRisk('CRITICAL', 3)).toBe('CRITICAL');
    expect(escalateSpoilageRisk('EXPIRED', 2)).toBe('EXPIRED');
  });

  test('computeBatchFreshness applies recent breach escalation to spoilageRisk and dispatchPriority', () => {
    const freshClean = computeBatchFreshness(batchInput(), NOW);
    expect(freshClean.spoilageRisk).toBe('LOW');
    expect(freshClean.dispatchPriority).toBe('NORMAL');

    const oneBreach = computeBatchFreshness({ ...batchInput(), temperatureBreachCount: 1 }, NOW);
    expect(oneBreach.spoilageRisk).toBe('MEDIUM');
    expect(oneBreach.dispatchPriority).toBe('PRIORITY');

    const twoBreaches = computeBatchFreshness({ ...batchInput(), temperatureBreachCount: 2 }, NOW);
    expect(twoBreaches.spoilageRisk).toBe('HIGH');
    expect(twoBreaches.dispatchPriority).toBe('URGENT');

    const expiringBreach = computeBatchFreshness(
      { ...batchInput({ expiresAt: expiresInHours(12) }), temperatureBreachCount: 2 },
      NOW,
    );
    expect(expiringBreach.spoilageRisk).toBe('CRITICAL');
    expect(expiringBreach.dispatchPriority).toBe('DO_NOT_DISPATCH');
  });

  test('recent breach window starts 48 hours before now', () => {
    expect(resolveRecentBreachWindowStart(NOW)).toEqual(new Date(NOW.getTime() - 48 * HOUR_MS));
  });
});
