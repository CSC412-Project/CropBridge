import {
  computeBatchFreshness,
  resolveFreshnessThresholds,
  type FreshnessStatus,
  type FreshnessThresholds,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn } from '../common/currency';
import { computeTransitAssessment, type TransitAssessment } from '../common/transit-matrix';
import type { Batch } from '../db/schema';

export type RetailRouteStorageCondition = 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
export type RetailRouteVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

/** Verified distributor fields needed by the retail auto-router. */
export interface RetailRouteDistributor {
  userId: string;
  businessName: string;
  lga: string;
  coverageLgas: readonly string[];
  storageCapacity: RetailRouteStorageCondition;
  verificationStatus: RetailRouteVerificationStatus;
}

/** Joined distributor batch candidate returned by the routing repository. */
export interface RetailRouteCandidateRow {
  batch: Batch;
  distributor: RetailRouteDistributor;
}

export interface RetailRouteOptions {
  productId: string;
  quantity: number;
  deliveryLga: string;
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
}

export interface RetailRouteBatchAllocation {
  batchId: string;
  productId: string;
  distributorId: string;
  businessName: string;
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
  transitAssessment: TransitAssessment;
}

export interface RetailRouteDistributorRecommendation {
  userId: string;
  businessName: string;
  lga: string;
  coverageLgas: string[];
  storageCapacity: RetailRouteStorageCondition;
  allocatedQuantity: number;
  estimatedTotalKobo: number;
  estimatedTotalNgn: number;
  currency: typeof CURRENCY;
  batches: RetailRouteBatchAllocation[];
}

export interface RetailRoutePlan {
  productId: string;
  deliveryLga: string;
  requestedQuantity: number;
  allocatedQuantity: number;
  shortfallQuantity: number;
  isFullyMatched: boolean;
  estimatedTotalKobo: number;
  estimatedTotalNgn: number;
  currency: typeof CURRENCY;
  recommendedDistributors: RetailRouteDistributorRecommendation[];
  selectedBatches: RetailRouteBatchAllocation[];
}

interface RankedRetailCandidate {
  candidate: RetailRouteCandidateRow;
  freshness: ReturnType<typeof computeBatchFreshness>;
  transitAssessment: TransitAssessment;
}

/**
 * Build a read-only retail order route plan. Only VERIFIED distributors whose
 * coverage includes `deliveryLga` are eligible; their active, unflagged stock
 * is selected strictly FEFO (`expires_at ASC`), priced with compute-on-read
 * near-expiry markdown, and filtered to batches that survive estimated transit
 * (so every recommendation can actually be checked out).
 */
export function buildRetailRoutePlan(
  candidates: readonly RetailRouteCandidateRow[],
  options: RetailRouteOptions,
): RetailRoutePlan {
  const now = options.now ?? new Date();
  const thresholds = resolveFreshnessThresholds(options.thresholds);
  const deliveryLga = options.deliveryLga;
  const eligible: RankedRetailCandidate[] = [];

  for (const candidate of candidates) {
    const { batch, distributor } = candidate;

    if (distributor.verificationStatus !== 'VERIFIED') continue;
    if (distributor.userId !== batch.ownerId) continue;
    if (!distributor.coverageLgas.includes(deliveryLga)) continue;
    if (batch.productId !== options.productId) continue;
    if (batch.isFlagged === true) continue;
    if (batch.quantityAvailable <= 0) continue;
    if (batch.expiresAt.getTime() <= now.getTime()) continue;

    const storageNeeds = normalizeStorageCondition(batch.storageNeeds);
    const actualStorage =
      batch.actualStorage === null || batch.actualStorage === undefined
        ? null
        : normalizeStorageCondition(batch.actualStorage);

    const freshness = computeBatchFreshness(
      {
        unitPriceKobo: batch.unitPriceKobo,
        expiresAt: batch.expiresAt,
        quantityAvailable: batch.quantityAvailable,
        storageNeeds,
        actualStorage,
      },
      now,
      thresholds,
    );
    if (freshness.freshnessStatus === 'EXPIRED') continue;

    const transitAssessment = computeTransitAssessment(batch.lga, deliveryLga, freshness.hoursLeft);
    if (transitAssessment.transitWarning === 'EXCEEDS_SHELF_LIFE') continue;

    eligible.push({ candidate, freshness, transitAssessment });
  }

  eligible.sort((a, b) => {
    const expiryDiff =
      a.candidate.batch.expiresAt.getTime() - b.candidate.batch.expiresAt.getTime();
    if (expiryDiff !== 0) return expiryDiff;

    const createdDiff =
      a.candidate.batch.createdAt.getTime() - b.candidate.batch.createdAt.getTime();
    if (createdDiff !== 0) return createdDiff;

    return a.candidate.batch.id.localeCompare(b.candidate.batch.id);
  });

  const selectedBatches: RetailRouteBatchAllocation[] = [];
  const distributorMap = new Map<string, RetailRouteDistributorRecommendation>();
  let remaining = options.quantity;
  let totalKobo = 0;

  for (const item of eligible) {
    if (remaining <= 0) break;

    const { batch, distributor } = item.candidate;
    const allocated = Math.min(batch.quantityAvailable, remaining);
    if (allocated <= 0) continue;

    const lineTotalKobo = item.freshness.effectiveUnitPriceKobo * allocated;
    totalKobo += lineTotalKobo;
    remaining -= allocated;

    const allocation: RetailRouteBatchAllocation = {
      batchId: batch.id,
      productId: batch.productId,
      distributorId: distributor.userId,
      businessName: distributor.businessName,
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
      transitAssessment: item.transitAssessment,
    };
    selectedBatches.push(allocation);

    const existing = distributorMap.get(distributor.userId);
    if (existing) {
      existing.batches.push(allocation);
      existing.allocatedQuantity += allocated;
      existing.estimatedTotalKobo += lineTotalKobo;
      existing.estimatedTotalNgn = koboToNgn(existing.estimatedTotalKobo);
    } else {
      distributorMap.set(distributor.userId, {
        userId: distributor.userId,
        businessName: distributor.businessName,
        lga: distributor.lga,
        coverageLgas: [...distributor.coverageLgas],
        storageCapacity: distributor.storageCapacity,
        allocatedQuantity: allocated,
        estimatedTotalKobo: lineTotalKobo,
        estimatedTotalNgn: koboToNgn(lineTotalKobo),
        currency: CURRENCY,
        batches: [allocation],
      });
    }
  }

  const allocatedQuantity = options.quantity - remaining;
  const shortfallQuantity = Math.max(0, remaining);

  return {
    productId: options.productId,
    deliveryLga,
    requestedQuantity: options.quantity,
    allocatedQuantity,
    shortfallQuantity,
    isFullyMatched: shortfallQuantity === 0,
    estimatedTotalKobo: totalKobo,
    estimatedTotalNgn: koboToNgn(totalKobo),
    currency: CURRENCY,
    recommendedDistributors: [...distributorMap.values()],
    selectedBatches,
  };
}

function normalizeStorageCondition(value: string | null | undefined): RetailRouteStorageCondition {
  if (value === 'COOL_ROOM' || value === 'CHILLED' || value === 'AMBIENT') {
    return value;
  }
  return 'AMBIENT';
}
