import { parseDomainConfig } from '../common/config/domain-config';
import { CURRENCY, type CurrencyCode, koboToNgn } from '../common/currency';

const MILLISECONDS_PER_HOUR = 3_600_000;

/** Temperature breaches within this rolling window escalate spoilage risk. */
export const RECENT_TEMPERATURE_BREACH_WINDOW_HOURS = 48;

export type FreshnessStatus = 'FRESH' | 'EXPIRING_SOON' | 'EXPIRED';

export type SpoilageRisk = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'EXPIRED';

export type DispatchPriority = 'NORMAL' | 'PRIORITY' | 'URGENT' | 'DO_NOT_DISPATCH';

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
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null;
  /** Count of recent temperature-breach logs for this batch (defaults to 0). */
  temperatureBreachCount?: number;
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
  freshnessScore: number;
  spoilageRisk: SpoilageRisk;
  dispatchPriority: DispatchPriority;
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

function computeFreshnessScore(
  hoursLeft: number,
  freshnessStatus: FreshnessStatus,
  thresholds: FreshnessThresholds,
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED',
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null,
): number {
  if (freshnessStatus === 'EXPIRED') {
    return 0;
  }

  let baseScore: number;

  if (freshnessStatus === 'EXPIRING_SOON') {
    // Score decreases from 100 at the threshold to 50 at 0 hours
    const t = Math.max(0, hoursLeft / thresholds.expiringSoonHours);
    baseScore = Math.round(100 * (1 - t) + 50 * t);
  } else {
    // FRESH: score decreases smoothly from 100 as hours remaining decreases
    // A batch with >75% of shelf life remaining scores 100,
    // while one with <25% remaining scores proportionally lower.
    const defaultLife = thresholds.expiringSoonHours * 2; // approximate default shelf life
    const t = Math.max(0, Math.min(1, 1 - hoursLeft / defaultLife));
    baseScore = Math.round(100 * (1 - t));
  }

  // Apply storage penalty if actualStorage is warmer than storageNeeds
  const storagePenalty = computeStoragePenalty(storageNeeds, actualStorage);
  const score = Math.max(0, Math.min(100, baseScore - storagePenalty));

  return score;
}

function computeStoragePenalty(
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED',
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null,
): number {
  if (!actualStorage) {
    return 0;
  }

  // Warmers are worse: AMBIENT > COOL_ROOM > CHILLED
  const warmthRank: Record<'AMBIENT' | 'COOL_ROOM' | 'CHILLED', number> = {
    AMBIENT: 3,
    COOL_ROOM: 2,
    CHILLED: 1,
  };

  const neededRank = warmthRank[storageNeeds];
  const actualRank = warmthRank[actualStorage];

  if (actualRank > neededRank) {
    // actual storage is warmer than needed - apply penalty
    return (actualRank - neededRank) * 15;
  }

  return 0;
}

function computeSpoilageRisk(
  hoursLeft: number,
  freshnessStatus: FreshnessStatus,
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED',
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null,
): SpoilageRisk {
  if (freshnessStatus === 'EXPIRED') {
    return 'EXPIRED';
  }

  if (freshnessStatus === 'EXPIRING_SOON') {
    if (hoursLeft <= 0) {
      return 'CRITICAL';
    }
    if (hoursLeft <= 12) {
      return 'HIGH';
    }
    if (hoursLeft <= 24) {
      return 'MEDIUM';
    }
    return 'LOW';
  }

  // FRESH status
  if (hoursLeft <= 24) {
    return 'HIGH';
  }
  if (hoursLeft <= 48) {
    return 'MEDIUM';
  }
  if (actualStorage && computeStoragePenalty(storageNeeds, actualStorage) > 0) {
    return 'MEDIUM';
  }
  return 'LOW';
}

/** Start timestamp of the rolling window used to treat breaches as recent. */
export function resolveRecentBreachWindowStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - RECENT_TEMPERATURE_BREACH_WINDOW_HOURS * MILLISECONDS_PER_HOUR);
}

/**
 * Escalate base spoilage risk based on recent temperature breaches:
 * 1 breach raises risk by one tier, 2+ breaches raise it by two tiers.
 * EXPIRED stays EXPIRED and CRITICAL is already the highest active tier.
 */
export function escalateSpoilageRisk(baseRisk: SpoilageRisk, breachCount: number): SpoilageRisk {
  if (baseRisk === 'EXPIRED') {
    return 'EXPIRED';
  }
  if (!Number.isFinite(breachCount) || breachCount <= 0) {
    return baseRisk;
  }

  const ladder: SpoilageRisk[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  const currentIndex = ladder.indexOf(baseRisk);
  const steps = breachCount >= 2 ? 2 : 1;
  return ladder[Math.min(ladder.length - 1, currentIndex + steps)] ?? baseRisk;
}

function computeDispatchPriority(
  spoilageRisk: SpoilageRisk,
  freshnessStatus: FreshnessStatus,
): DispatchPriority {
  if (freshnessStatus === 'EXPIRED' || spoilageRisk === 'CRITICAL') {
    return 'DO_NOT_DISPATCH';
  }
  if (spoilageRisk === 'HIGH') {
    return 'URGENT';
  }
  if (spoilageRisk === 'MEDIUM') {
    return 'PRIORITY';
  }
  return 'NORMAL';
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

  const freshnessScore = computeFreshnessScore(
    hoursLeft,
    freshnessStatus,
    thresholds,
    input.storageNeeds,
    input.actualStorage,
  );

  const baseSpoilageRisk = computeSpoilageRisk(
    hoursLeft,
    freshnessStatus,
    input.storageNeeds,
    input.actualStorage,
  );
  const spoilageRisk = escalateSpoilageRisk(baseSpoilageRisk, input.temperatureBreachCount ?? 0);

  const dispatchPriority = computeDispatchPriority(spoilageRisk, freshnessStatus);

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
    freshnessScore,
    spoilageRisk,
    dispatchPriority,
  };
}
