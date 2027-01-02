import {
  computeBatchFreshness,
  resolveFreshnessThresholds,
  type DispatchPriority,
  type FreshnessStatus,
  type FreshnessThresholds,
  type SpoilageRisk,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn, ngnToKobo } from '../common/currency';
import { computeTransitAssessment, type TransitAssessment } from '../common/transit-matrix';
import type { Batch } from '../db/schema';

export type ProcurementStorageCondition = 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';

export interface ProcurementCandidateRow {
  batch: Batch;
  farmerName: string;
}

export interface ProcurementMatchOptions {
  productId: string;
  quantityNeeded: number;
  targetLgas: readonly string[];
  distributorLga: string;
  coverageLgas: readonly string[];
  maxUnitPrice?: number;
  requiredStorage?: ProcurementStorageCondition;
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
  temperatureBreachCounts?: ReadonlyMap<string, number>;
}

export interface ProcurementAllocation {
  batchId: string;
  productId: string;
  farmerId: string;
  farmerName: string;
  farmerLga: string;
  lga: string;
  unit: string;
  quantityAvailable: number;
  quantity: number;
  allocatedQuantity: number;
  unitPriceKobo: number;
  effectiveUnitPriceKobo: number;
  unitPrice: number;
  effectiveUnitPrice: number;
  discountPercent: number;
  lineTotalKobo: number;
  lineTotalNgn: number;
  lineTotal: number;
  currency: typeof CURRENCY;
  harvestedAt: Date;
  expiresAt: Date;
  hoursLeft: number;
  freshnessStatus: FreshnessStatus;
  spoilageRisk: SpoilageRisk;
  dispatchPriority: DispatchPriority;
  storageNeeds: ProcurementStorageCondition;
  transitAssessment: TransitAssessment;
}

export interface ProcurementMatchResponse {
  requestedQuantity: number;
  allocatedQuantity: number;
  shortfallQuantity: number;
  isFullyMatched: boolean;
  estimatedTotalNgn: number;
  currency: typeof CURRENCY;
  allocations: ProcurementAllocation[];
}

function normalizeStorageNeeds(value: string | null | undefined): ProcurementStorageCondition {
  if (value === 'COOL_ROOM' || value === 'CHILLED' || value === 'AMBIENT') {
    return value;
  }
  return 'AMBIENT';
}

interface RankedCandidate {
  candidate: ProcurementCandidateRow;
  freshness: ReturnType<typeof computeBatchFreshness>;
  storageNeeds: ProcurementStorageCondition;
  transitAssessment: TransitAssessment;
  viabilityRank: number;
  lgaRank: number;
}

/**
 * Build a read-only multi-farmer FEFO allocation plan for a distributor.
 *
 * Eligibility: matching product, positive stock, not expired, unflagged batch
 * in one of the target LGAs, optionally matching storage needs and price cap.
 * Priority: batches that survive estimated transit first, then same/covered
 * LGA batches, then soonest expiry (`expires_at ASC`).
 */
export function buildProcurementPlan(
  candidates: readonly ProcurementCandidateRow[],
  options: ProcurementMatchOptions,
): ProcurementMatchResponse {
  const now = options.now ?? new Date();
  const thresholds = resolveFreshnessThresholds(options.thresholds);
  const targetLgaSet = new Set(options.targetLgas);
  const coverageLgaSet = new Set(options.coverageLgas);
  const maxUnitPriceKobo =
    options.maxUnitPrice === undefined ? undefined : ngnToKobo(options.maxUnitPrice);

  const eligible: RankedCandidate[] = [];

  for (const candidate of candidates) {
    const { batch } = candidate;

    if (batch.productId !== options.productId) continue;
    if (batch.isFlagged === true) continue;
    if (batch.quantityAvailable <= 0) continue;
    if (batch.expiresAt.getTime() <= now.getTime()) continue;
    if (targetLgaSet.size > 0 && !targetLgaSet.has(batch.lga)) continue;

    const storageNeeds = normalizeStorageNeeds(batch.storageNeeds);
    if (options.requiredStorage && storageNeeds !== options.requiredStorage) continue;

    const freshness = computeBatchFreshness(
      {
        unitPriceKobo: batch.unitPriceKobo,
        expiresAt: batch.expiresAt,
        quantityAvailable: batch.quantityAvailable,
        storageNeeds,
        actualStorage: (batch.actualStorage ?? null) as ProcurementStorageCondition | null,
        temperatureBreachCount: options.temperatureBreachCounts?.get(batch.id) ?? 0,
      },
      now,
      thresholds,
    );

    if (freshness.freshnessStatus === 'EXPIRED') continue;
    if (maxUnitPriceKobo !== undefined && freshness.effectiveUnitPriceKobo > maxUnitPriceKobo) {
      continue;
    }

    const transitAssessment = computeTransitAssessment(
      batch.lga,
      options.distributorLga,
      freshness.hoursLeft,
    );
    const viabilityRank = transitAssessment.remainingAfterTransitHours > 0 ? 0 : 1;
    const lgaRank =
      batch.lga === options.distributorLga ? 0 : coverageLgaSet.has(batch.lga) ? 1 : 2;

    eligible.push({
      candidate,
      freshness,
      storageNeeds,
      transitAssessment,
      viabilityRank,
      lgaRank,
    });
  }

  eligible.sort((a, b) => {
    if (a.viabilityRank !== b.viabilityRank) return a.viabilityRank - b.viabilityRank;
    if (a.lgaRank !== b.lgaRank) return a.lgaRank - b.lgaRank;

    const expiryDiff =
      a.candidate.batch.expiresAt.getTime() - b.candidate.batch.expiresAt.getTime();
    if (expiryDiff !== 0) return expiryDiff;

    const createdDiff =
      a.candidate.batch.createdAt.getTime() - b.candidate.batch.createdAt.getTime();
    if (createdDiff !== 0) return createdDiff;

    return a.candidate.batch.id.localeCompare(b.candidate.batch.id);
  });

  const allocations: ProcurementAllocation[] = [];
  let remaining = options.quantityNeeded;
  let totalKobo = 0;

  for (const item of eligible) {
    if (remaining <= 0) break;

    const { batch } = item.candidate;
    const allocated = Math.min(batch.quantityAvailable, remaining);
    if (allocated <= 0) continue;

    const lineTotalKobo = item.freshness.effectiveUnitPriceKobo * allocated;
    totalKobo += lineTotalKobo;
    remaining -= allocated;

    allocations.push({
      batchId: batch.id,
      productId: batch.productId,
      farmerId: batch.ownerId,
      farmerName: item.candidate.farmerName,
      farmerLga: batch.lga,
      lga: batch.lga,
      unit: batch.unit,
      quantityAvailable: batch.quantityAvailable,
      quantity: allocated,
      allocatedQuantity: allocated,
      unitPriceKobo: item.freshness.unitPriceKobo,
      effectiveUnitPriceKobo: item.freshness.effectiveUnitPriceKobo,
      unitPrice: item.freshness.unitPrice,
      effectiveUnitPrice: item.freshness.effectiveUnitPrice,
      discountPercent: item.freshness.discountPercent,
      lineTotalKobo,
      lineTotalNgn: koboToNgn(lineTotalKobo),
      lineTotal: koboToNgn(lineTotalKobo),
      currency: CURRENCY,
      harvestedAt: batch.harvestedAt,
      expiresAt: batch.expiresAt,
      hoursLeft: item.freshness.hoursLeft,
      freshnessStatus: item.freshness.freshnessStatus,
      spoilageRisk: item.freshness.spoilageRisk,
      dispatchPriority: item.freshness.dispatchPriority,
      storageNeeds: item.storageNeeds,
      transitAssessment: item.transitAssessment,
    });
  }

  const allocatedQuantity = options.quantityNeeded - remaining;
  const shortfallQuantity = Math.max(0, remaining);

  return {
    requestedQuantity: options.quantityNeeded,
    allocatedQuantity,
    shortfallQuantity,
    isFullyMatched: shortfallQuantity === 0,
    estimatedTotalNgn: koboToNgn(totalKobo),
    currency: CURRENCY,
    allocations,
  };
}
