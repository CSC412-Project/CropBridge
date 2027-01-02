import { CURRENCY, koboToNgn } from '../common/currency';
import type { Batch, Product, UserRole } from '../db/schema';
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
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BatchResponseOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
  temperatureBreachCount?: number;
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
      storageNeeds: batch.storageNeeds as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM',
      actualStorage: batch.actualStorage as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM' | null,
      temperatureBreachCount: options.temperatureBreachCount ?? 0,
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
    storageNeeds: (batch.storageNeeds ?? 'AMBIENT') as 'AMBIENT' | 'COOL_ROOM' | 'CHILLED',
    actualStorage: (batch.actualStorage ?? null) as 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    ...freshness,
    currency: CURRENCY,
  };
}

/** Convenience wrapper resolving thresholds once for mapping a list of batches. */
export function mapBatchResponses(
  rows: Batch[],
  now: Date = new Date(),
  temperatureBreachCounts?: ReadonlyMap<string, number>,
): BatchResponse[] {
  const thresholds = resolveFreshnessThresholds();
  return rows.map((batch) =>
    toBatchResponse(batch, {
      now,
      thresholds,
      temperatureBreachCount: temperatureBreachCounts?.get(batch.id) ?? 0,
    }),
  );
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

/** Hard cap on how many custody hops traceability will follow. */
export const MAX_TRACEABILITY_DEPTH = 20;

export type TraceabilityErrorCode = 'BATCH_NOT_FOUND' | 'BROKEN_CHAIN';

/** Pure failure raised while assembling a batch traceability chain. */
export class TraceabilityError extends Error {
  constructor(
    readonly code: TraceabilityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TraceabilityError';
  }
}

/** Joined batch/owner/product row used by the traceability endpoint. */
export interface TraceabilityRow {
  batch: Batch;
  ownerName: string;
  ownerRole: UserRole;
  productName: string;
  productLocalName: string | null;
}

/** One custody hop in a traceability chain (origin first). */
export interface TraceabilityStep {
  batchId: string;
  productId: string;
  ownerId: string;
  ownerName: string;
  ownerRole: UserRole;
  sourceBatchId: string | null;
  lga: string;
  unit: string;
  quantityAvailable: number;
  unitPriceKobo: number;
  unitPrice: number;
  harvestedAt: Date;
  expiresAt: Date;
  createdAt: Date;
}

/** Raw JSON payload returned by `GET /api/v1/batches/:id/traceability`. */
export interface TraceabilityResponse {
  batchId: string;
  productId: string;
  productName: string;
  productLocalName: string | null;
  originBatchId: string;
  originFarmerId: string;
  originFarmerName: string;
  originLga: string;
  harvestedAt: Date;
  expiresAt: Date;
  shelfLifePreserved: boolean;
  chain: TraceabilityStep[];
}

function toTraceabilityStep(row: TraceabilityRow): TraceabilityStep {
  const { batch } = row;
  return {
    batchId: batch.id,
    productId: batch.productId,
    ownerId: batch.ownerId,
    ownerName: row.ownerName,
    ownerRole: row.ownerRole,
    sourceBatchId: batch.sourceBatchId,
    lga: batch.lga,
    unit: batch.unit,
    quantityAvailable: batch.quantityAvailable,
    unitPriceKobo: batch.unitPriceKobo,
    unitPrice: koboToNgn(batch.unitPriceKobo),
    harvestedAt: batch.harvestedAt,
    expiresAt: batch.expiresAt,
    createdAt: batch.createdAt,
  };
}

/**
 * Assemble a traceability response from rows ordered current-batch-first
 * (each row's `sourceBatchId` points at the next row) up to the originating
 * farmer batch. The returned `chain` runs origin-first and asserts that every
 * hop kept the originating `harvestedAt`/`expiresAt` (no shelf-life reset).
 */
export function buildTraceabilityResponse(rows: readonly TraceabilityRow[]): TraceabilityResponse {
  if (rows.length === 0) {
    throw new TraceabilityError('BATCH_NOT_FOUND', 'Batch not found');
  }
  if (rows.length > MAX_TRACEABILITY_DEPTH) {
    throw new TraceabilityError(
      'BROKEN_CHAIN',
      `Traceability chain exceeds the maximum depth of ${MAX_TRACEABILITY_DEPTH}`,
    );
  }

  for (let index = 0; index < rows.length - 1; index += 1) {
    const child = rows[index];
    const parent = rows[index + 1];
    if (!child || !parent || child.batch.sourceBatchId !== parent.batch.id) {
      throw new TraceabilityError('BROKEN_CHAIN', 'Traceability chain is not contiguous');
    }
  }

  const leaf = rows[0];
  const originRow = rows[rows.length - 1];
  if (!leaf || !originRow) {
    throw new TraceabilityError('BATCH_NOT_FOUND', 'Batch not found');
  }
  if (originRow.batch.sourceBatchId !== null) {
    throw new TraceabilityError(
      'BROKEN_CHAIN',
      'Traceability chain does not reach an originating batch',
    );
  }
  if (rows.some((row) => row.batch.productId !== leaf.batch.productId)) {
    throw new TraceabilityError('BROKEN_CHAIN', 'Traceability chain mixes different products');
  }

  const chain = [...rows].reverse().map(toTraceabilityStep);
  const origin = originRow.batch;
  const shelfLifePreserved = chain.every(
    (step) =>
      step.harvestedAt.getTime() === origin.harvestedAt.getTime() &&
      step.expiresAt.getTime() === origin.expiresAt.getTime(),
  );

  return {
    batchId: leaf.batch.id,
    productId: leaf.batch.productId,
    productName: leaf.productName,
    productLocalName: leaf.productLocalName,
    originBatchId: origin.id,
    originFarmerId: origin.ownerId,
    originFarmerName: originRow.ownerName,
    originLga: origin.lga,
    harvestedAt: origin.harvestedAt,
    expiresAt: origin.expiresAt,
    shelfLifePreserved,
    chain,
  };
}
