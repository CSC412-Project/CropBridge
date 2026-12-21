import { parseDomainConfig } from '../common/config/domain-config';
import { CURRENCY, type CurrencyCode, koboToNgn } from '../common/currency';

const MILLISECONDS_PER_HOUR = 3_600_000;

export type FreshnessStatus = 'FRESH' | 'EXPIRING_SOON' | 'EXPIRED';

export interface FreshnessThresholds {
  /** Hours remaining at or below which a batch is considered expiring soon. */
  expiringSoonHours: number;
  /** Discount percent (0-100) applied while a batch is `EXPIRING_SOON`. */
  expiringDiscountPercent: number;
}

export interface BatchFreshnessInput {
  unitPriceKobo: number;
  expiresAt: Date;
  quantityAvailable: number;
}

export interface BatchFreshness {
  hoursLeft: number;
  freshnessStatus: FreshnessStatus;
  discountPercent: number;
  unitPriceKobo: number;
  effectiveUnitPriceKobo: number;
  unitPrice: number;
  effectiveUnitPrice: number;
  currency: CurrencyCode;
  isBuyable: boolean;
}

function assertValidThresholds(thresholds: FreshnessThresholds): void {
  if (!Number.isFinite(thresholds.expiringSoonHours) || thresholds.expiringSoonHours <= 0) {
    throw new Error('expiringSoonHours must be a finite positive number');
  }
  if (
    !Number.isFinite(thresholds.expiringDiscountPercent) ||
    !Number.isInteger(thresholds.expiringDiscountPercent) ||
    thresholds.expiringDiscountPercent < 0 ||
    thresholds.expiringDiscountPercent > 100
  ) {
    throw new Error('expiringDiscountPercent must be an integer between 0 and 100');
  }
}

/**
 * Resolve freshness thresholds from explicit overrides or the validated env
 * configuration (`EXPIRING_SOON_HOURS`, `EXPIRING_DISCOUNT_PERCENT`).
 */
export function resolveFreshnessThresholds(
  overrides: Partial<FreshnessThresholds> = {},
): FreshnessThresholds {
  const needsEnv =
    overrides.expiringSoonHours === undefined || overrides.expiringDiscountPercent === undefined;
  const envConfig = needsEnv
    ? parseDomainConfig()
    : { EXPIRING_SOON_HOURS: 0, EXPIRING_DISCOUNT_PERCENT: 0 };

  const thresholds: FreshnessThresholds = {
    expiringSoonHours: overrides.expiringSoonHours ?? envConfig.EXPIRING_SOON_HOURS,
    expiringDiscountPercent:
      overrides.expiringDiscountPercent ?? envConfig.EXPIRING_DISCOUNT_PERCENT,
  };

  assertValidThresholds(thresholds);
  return thresholds;
}

/** Compute remaining shelf life in hours, rounded to one decimal place. */
export function computeHoursLeft(expiresAt: Date, now: Date = new Date()): number {
  const expiryMs = expiresAt.getTime();
  const nowMs = now.getTime();
  if (!Number.isFinite(expiryMs) || !Number.isFinite(nowMs)) {
    throw new Error('expiresAt and now must be valid dates');
  }

  const rawHours = (expiryMs - nowMs) / MILLISECONDS_PER_HOUR;
  const rounded = Math.round(rawHours * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Exact (unrounded) hours used for expiry and discount boundary decisions. */
function computeRawHoursLeft(expiresAt: Date, now: Date): number {
  return (expiresAt.getTime() - now.getTime()) / MILLISECONDS_PER_HOUR;
}

export function getFreshnessStatus(
  hoursLeft: number,
  thresholds: Pick<FreshnessThresholds, 'expiringSoonHours'> = resolveFreshnessThresholds(),
): FreshnessStatus {
  if (hoursLeft <= 0) {
    return 'EXPIRED';
  }
  if (hoursLeft <= thresholds.expiringSoonHours) {
    return 'EXPIRING_SOON';
  }
  return 'FRESH';
}

export function computeDiscountPercent(
  freshnessStatus: FreshnessStatus,
  thresholds: Pick<FreshnessThresholds, 'expiringDiscountPercent'> = resolveFreshnessThresholds(),
): number {
  return freshnessStatus === 'EXPIRING_SOON' ? thresholds.expiringDiscountPercent : 0;
}

export function computeEffectiveUnitPriceKobo(
  unitPriceKobo: number,
  discountPercent: number,
): number {
  if (!Number.isFinite(unitPriceKobo) || unitPriceKobo < 0) {
    throw new Error('unitPriceKobo must be a finite non-negative number');
  }
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error('discountPercent must be between 0 and 100');
  }
  return Math.round((unitPriceKobo * (100 - discountPercent)) / 100);
}

/**
 * Compute all derived freshness, markdown, and NGN price fields for a batch on
 * read. Pure and zero-IO: no cron jobs or database writes required.
 */
export function computeBatchFreshness(
  input: BatchFreshnessInput,
  now: Date = new Date(),
  thresholdOverrides: Partial<FreshnessThresholds> = {},
): BatchFreshness {
  const thresholds = resolveFreshnessThresholds(thresholdOverrides);
  const rawHoursLeft = computeRawHoursLeft(input.expiresAt, now);
  const hoursLeft = computeHoursLeft(input.expiresAt, now);
  const freshnessStatus = getFreshnessStatus(rawHoursLeft, thresholds);
  const discountPercent = computeDiscountPercent(freshnessStatus, thresholds);
  const effectiveUnitPriceKobo = computeEffectiveUnitPriceKobo(
    input.unitPriceKobo,
    discountPercent,
  );

  return {
    hoursLeft,
    freshnessStatus,
    discountPercent,
    unitPriceKobo: input.unitPriceKobo,
    effectiveUnitPriceKobo,
    unitPrice: koboToNgn(input.unitPriceKobo),
    effectiveUnitPrice: koboToNgn(effectiveUnitPriceKobo),
    currency: CURRENCY,
    isBuyable: input.quantityAvailable > 0 && rawHoursLeft > 0,
  };
}
