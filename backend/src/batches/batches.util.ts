import { CURRENCY } from '../common/currency';
import type { Batch, Product } from '../db/schema';
import {
  computeBatchFreshness,
  resolveFreshnessThresholds,
  type BatchFreshness,
  type FreshnessThresholds,
} from './freshness.util';

const MILLISECONDS_PER_HOUR = 3_600_000;

/** Raw JSON batch shape returned by `/api/v1/batches` endpoints. */
export interface BatchResponse extends BatchFreshness {
  id: string;
  productId: string;
  ownerId: string;
  sourceBatchId: string | null;
  lga: string;
  unit: string;
  quantityAvailable: number;
  harvestedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface BatchResponseOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
}

export interface BatchTimelineInput {
  harvestedAt?: Date;
  expiresAt?: Date;
}

export interface BatchTimeline {
  harvestedAt: Date;
  expiresAt: Date;
}

/**
 * Resolve harvest/expiry timestamps for a new batch. `harvestedAt` defaults to
 * `now`; `expiresAt` defaults to `harvestedAt + product.defaultShelfLifeHours`.
 * Enforces `expiresAt > harvestedAt` and `expiresAt` strictly in the future.
 */
export function resolveBatchTimeline(
  input: BatchTimelineInput,
  defaultShelfLifeHours: number,
  now: Date = new Date(),
): BatchTimeline {
  if (!Number.isFinite(defaultShelfLifeHours) || defaultShelfLifeHours <= 0) {
    throw new Error('defaultShelfLifeHours must be a positive number');
  }

  const harvestedAt = input.harvestedAt ?? now;
  if (!Number.isFinite(harvestedAt.getTime())) {
    throw new Error('harvestedAt must be a valid date');
  }

  const expiresAt =
    input.expiresAt ??
    new Date(harvestedAt.getTime() + defaultShelfLifeHours * MILLISECONDS_PER_HOUR);
  if (!Number.isFinite(expiresAt.getTime())) {
    throw new Error('expiresAt must be a valid date');
  }

  if (expiresAt.getTime() <= harvestedAt.getTime()) {
    throw new Error('expiresAt must be after harvestedAt');
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw new Error('expiresAt must not be in the past');
  }

  return { harvestedAt, expiresAt };
}

/** Map a Drizzle batch row to the raw JSON API shape with computed freshness. */
export function toBatchResponse(batch: Batch, options: BatchResponseOptions = {}): BatchResponse {
  const freshness = computeBatchFreshness(
    {
      unitPriceKobo: batch.unitPriceKobo,
      expiresAt: batch.expiresAt,
      quantityAvailable: batch.quantityAvailable,
    },
    options.now,
    options.thresholds,
  );

  return {
    id: batch.id,
    productId: batch.productId,
    ownerId: batch.ownerId,
    sourceBatchId: batch.sourceBatchId,
    lga: batch.lga,
    unit: batch.unit,
    quantityAvailable: batch.quantityAvailable,
    harvestedAt: batch.harvestedAt,
    expiresAt: batch.expiresAt,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    ...freshness,
    currency: CURRENCY,
  };
}

/** Convenience wrapper resolving thresholds once for mapping a list of batches. */
export function mapBatchResponses(rows: Batch[], now: Date = new Date()): BatchResponse[] {
  const thresholds = resolveFreshnessThresholds();
  return rows.map((batch) => toBatchResponse(batch, { now, thresholds }));
}

/** Compact product summary embedded in marketplace discovery batch listings. */
export interface MarketplaceProductSummary {
  id: string;
  name: string;
  localName: string | null;
  category: string;
  imageUrl: string | null;
  isHeritage: boolean;
}

/** Raw JSON marketplace batch shape returned by `/wholesale` and `/retail`. */
export interface MarketplaceBatchResponse extends BatchResponse {
  ownerName: string;
  product: MarketplaceProductSummary;
}

export interface MarketplaceBatchRow {
  batch: Batch;
  ownerName: string;
  product: Product;
}

/** Map a joined batch/owner/product row to the marketplace discovery shape. */
export function toMarketplaceBatchResponse(
  row: MarketplaceBatchRow,
  options: BatchResponseOptions = {},
): MarketplaceBatchResponse {
  return {
    ...toBatchResponse(row.batch, options),
    ownerName: row.ownerName,
    product: {
      id: row.product.id,
      name: row.product.name,
      localName: row.product.localName,
      category: row.product.category,
      imageUrl: row.product.imageUrl,
      isHeritage: row.product.isHeritage,
    },
  };
}
