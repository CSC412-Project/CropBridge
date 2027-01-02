import type { BatchTemperatureLog } from '../db/schema';

export type StorageCondition = 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';

export interface SafeTemperatureRange {
  minC: number;
  maxC: number;
}

/** Fallback safe ranges (°C) when a product has no explicit min/max. */
export const DEFAULT_SAFE_TEMPERATURE_RANGES: Readonly<
  Record<StorageCondition, SafeTemperatureRange>
> = {
  CHILLED: { minC: 0, maxC: 8 },
  COOL_ROOM: { minC: 10, maxC: 15 },
  AMBIENT: { minC: 15, maxC: 30 },
};

function parseFiniteNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Resolve the safe temperature range for a storage condition, preferring the
 * product's configured bounds (when non-null) and otherwise falling back to
 * the storage-condition defaults.
 */
export function resolveSafeTemperatureRange(
  storageCondition: StorageCondition,
  productSafeTempMinC?: number | string | null,
  productSafeTempMaxC?: number | string | null,
): SafeTemperatureRange {
  const defaults = DEFAULT_SAFE_TEMPERATURE_RANGES[storageCondition];
  const productMin = parseFiniteNumber(productSafeTempMinC);
  const productMax = parseFiniteNumber(productSafeTempMaxC);
  return {
    minC: productMin ?? defaults.minC,
    maxC: productMax ?? defaults.maxC,
  };
}

/** A reading breaches the safe range when strictly below min or above max. */
export function isTemperatureBreach(recordedTempC: number, range: SafeTemperatureRange): boolean {
  if (!Number.isFinite(recordedTempC)) {
    throw new Error('recordedTempC must be a finite number');
  }
  return recordedTempC < range.minC || recordedTempC > range.maxC;
}

/** Raw JSON response shape for one manually recorded temperature log. */
export interface TemperatureLogResponse {
  id: string;
  batchId: string;
  recordedBy: string;
  recordedTempC: number;
  storageCondition: StorageCondition;
  temperatureBreach: boolean;
  note: string | null;
  recordedAt: Date;
  createdAt: Date;
  safeTempMinC: number;
  safeTempMaxC: number;
}

export function toTemperatureLogResponse(
  log: BatchTemperatureLog,
  range: SafeTemperatureRange,
): TemperatureLogResponse {
  return {
    id: log.id,
    batchId: log.batchId,
    recordedBy: log.recordedBy,
    recordedTempC: Number(log.recordedTempC),
    storageCondition: log.storageCondition as StorageCondition,
    temperatureBreach: log.temperatureBreach,
    note: log.note,
    recordedAt: log.recordedAt,
    createdAt: log.createdAt,
    safeTempMinC: range.minC,
    safeTempMaxC: range.maxC,
  };
}
