import {
  computeBatchFreshness,
  resolveFreshnessThresholds,
  type BatchFreshness,
  type FreshnessThresholds,
  type BatchFreshnessInput,
} from '../batches/freshness.util';
import type { Batch } from '../db/schema';

/** Owned batch joined with the product summary needed for in-app expiry alerts. */
export interface AlertBatchRow {
  batch: Batch;
  productName: string;
  productLocalName: string | null;
  /** Recent breached temperature logs for this batch (defaults to 0). */
  temperatureBreachCount?: number;
}

/** Raw JSON alert item: batch freshness state plus product and stock context. */
export interface ExpiringAlertBatch extends BatchFreshness {
  id: string;
  productId: string;
  productName: string;
  productLocalName: string | null;
  ownerId: string;
  lga: string;
  unit: string;
  quantityAvailable: number;
  harvestedAt: Date;
  expiresAt: Date;
  temperatureBreachCount: number;
}

/** Raw JSON payload returned by `GET /api/v1/alerts/expiring`. */
export interface ExpiringAlertsResponse {
  expiringSoonCount: number;
  expiredCount: number;
  temperatureBreachCount: number;
  expiringSoon: ExpiringAlertBatch[];
  expired: ExpiringAlertBatch[];
  breachedBatches: ExpiringAlertBatch[];
}

export interface ExpiringAlertsOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
}

/** Map one owned batch row to the raw JSON alert shape with computed freshness. */
export function toExpiringAlertBatch(
  row: AlertBatchRow,
  options: ExpiringAlertsOptions = {},
): ExpiringAlertBatch {
  const temperatureBreachCount = row.temperatureBreachCount ?? 0;
  const freshness = computeBatchFreshness(
    {
      unitPriceKobo: row.batch.unitPriceKobo,
      expiresAt: row.batch.expiresAt,
      quantityAvailable: row.batch.quantityAvailable,
      storageNeeds: row.batch.storageNeeds as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM',
      actualStorage: row.batch.actualStorage as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM' | null,
      temperatureBreachCount,
    },
    options.now,
    options.thresholds,
  );

  return {
    id: row.batch.id,
    productId: row.batch.productId,
    productName: row.productName,
    productLocalName: row.productLocalName,
    ownerId: row.batch.ownerId,
    lga: row.batch.lga,
    unit: row.batch.unit,
    quantityAvailable: row.batch.quantityAvailable,
    harvestedAt: row.batch.harvestedAt,
    expiresAt: row.batch.expiresAt,
    temperatureBreachCount,
    ...freshness,
  };
}

/**
 * Classify an owner's in-stock batches into in-app expiry badges on read (no
 * cron/email/SMS). `expiringSoon` is ordered most urgent first (FEFO) and
 * `expired` most recently expired first; fresh and sold-out batches are omitted.
 */
export function buildExpiringAlerts(
  rows: readonly AlertBatchRow[],
  options: ExpiringAlertsOptions = {},
): ExpiringAlertsResponse {
  const now = options.now ?? new Date();
  const thresholds = resolveFreshnessThresholds(options.thresholds);
  const expiringSoon: ExpiringAlertBatch[] = [];
  const expired: ExpiringAlertBatch[] = [];
  const breachedBatches: ExpiringAlertBatch[] = [];
  let temperatureBreachCount = 0;

  for (const row of rows) {
    if (row.batch.quantityAvailable <= 0) {
      continue;
    }
    const alert = toExpiringAlertBatch(row, { now, thresholds });
    if (alert.freshnessStatus === 'EXPIRING_SOON') {
      expiringSoon.push(alert);
    } else if (alert.freshnessStatus === 'EXPIRED') {
      expired.push(alert);
    }
    if (alert.temperatureBreachCount > 0) {
      temperatureBreachCount += alert.temperatureBreachCount;
      breachedBatches.push(alert);
    }
  }

  expiringSoon.sort(compareExpiresAtAsc);
  expired.sort(compareExpiresAtDesc);
  breachedBatches.sort(compareExpiresAtAsc);

  return {
    expiringSoonCount: expiringSoon.length,
    expiredCount: expired.length,
    temperatureBreachCount,
    expiringSoon,
    expired,
    breachedBatches,
  };
}

function compareExpiresAtAsc(a: ExpiringAlertBatch, b: ExpiringAlertBatch): number {
  const diff = a.expiresAt.getTime() - b.expiresAt.getTime();
  return diff !== 0 ? diff : a.id.localeCompare(b.id);
}

function compareExpiresAtDesc(a: ExpiringAlertBatch, b: ExpiringAlertBatch): number {
  const diff = b.expiresAt.getTime() - a.expiresAt.getTime();
  return diff !== 0 ? diff : a.id.localeCompare(b.id);
}
