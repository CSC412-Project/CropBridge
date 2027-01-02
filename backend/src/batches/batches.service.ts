import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ngnToKobo } from '../common/currency';
import { computeBatchFreshness } from '../batches/freshness.util';
import { computeTransitAssessment, type TransitAssessment } from '../common/transit-matrix';
import { ProductsRepository } from '../products/products.repository';
import type {
  CreateBatchInput,
  ListMarketplaceBatchesQuery,
  UpdateBatchInput,
} from './batch.schemas';
import { BatchesRepository } from './batches.repository';
import {
  buildTraceabilityResponse,
  mapBatchResponses,
  MAX_TRACEABILITY_DEPTH,
  resolveBatchTimeline,
  toBatchResponse,
  toMarketplaceBatchResponse,
  TraceabilityError,
  type BatchResponse,
  type MarketplaceBatchResponse,
  type TraceabilityResponse,
  type TraceabilityRow,
} from './batches.util';
import { AuditService } from '../audit/audit.service';
import type { UserRole } from '../db/schema';
import { resolveFreshnessThresholds, resolveRecentBreachWindowStart } from './freshness.util';
import { FarmerProfilesService } from '../farmers/farmer-profiles.service';
import { resolveRequireVerification } from '../distributors/distributor-verification';
import { TemperatureLogsRepository } from './temperature-logs.repository';

@Injectable()
export class BatchesService {
  constructor(
    private readonly batchesRepository: BatchesRepository = new BatchesRepository(),
    private readonly productsRepository: ProductsRepository = new ProductsRepository(),
    private readonly auditService: AuditService = new AuditService(),
    private readonly farmerProfilesService: FarmerProfilesService = new FarmerProfilesService(),
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
  ) {}

  private async getRecentBreachCounts(
    batchIds: readonly string[],
    now: Date,
  ): Promise<Map<string, number>> {
    return this.temperatureLogsRepository.findRecentBreachCountsByBatchIds(
      batchIds,
      resolveRecentBreachWindowStart(now),
    );
  }

  /** Create a farmer-owned batch, defaulting expiry from the product shelf life. */
  async create(
    ownerId: string,
    input: CreateBatchInput,
    actorRole: UserRole = 'FARMER',
  ): Promise<BatchResponse> {
    await this.farmerProfilesService.assertCanList(ownerId);
    const product = await this.productsRepository.findById(input.productId);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const now = new Date();
    let timeline: { harvestedAt: Date; expiresAt: Date };
    try {
      timeline = resolveBatchTimeline(
        { harvestedAt: input.harvestedAt, expiresAt: input.expiresAt },
        product.defaultShelfLifeHours,
        now,
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Invalid batch expiry window',
      );
    }

    const created = await this.batchesRepository.insert({
      productId: input.productId,
      ownerId,
      sourceBatchId: null,
      lga: input.lga,
      unit: input.unit,
      quantityAvailable: input.quantityAvailable,
      unitPriceKobo: ngnToKobo(input.unitPrice),
      harvestedAt: timeline.harvestedAt,
      expiresAt: timeline.expiresAt,
      createdAt: now,
      updatedAt: now,
    });

    if (!created) {
      throw new Error('Failed to create batch');
    }

    await this.auditService.log({
      actorId: ownerId,
      actorRole,
      action: 'BATCH_CREATED',
      entityType: 'batch',
      entityId: created.id,
      metadata: {
        productId: created.productId,
        quantityAvailable: created.quantityAvailable,
        unitPriceKobo: created.unitPriceKobo,
      },
    });

    return toBatchResponse(created, { now });
  }

  /** List all batches owned by the current user, including expired history. */
  async listMine(ownerId: string): Promise<BatchResponse[]> {
    const rows = await this.batchesRepository.findByOwnerId(ownerId);
    const now = new Date();
    const breachCounts = await this.getRecentBreachCounts(
      rows.map((row) => row.id),
      now,
    );
    return mapBatchResponses(rows, now, breachCounts);
  }

  /** Browse buyable farmer-owned wholesale stock in FEFO order (DISTRIBUTOR view). */
  async listWholesale(query: ListMarketplaceBatchesQuery): Promise<MarketplaceBatchResponse[]> {
    return this.listMarketplace('FARMER', query);
  }

  /** Browse buyable distributor-owned retail stock in FEFO order (public/CUSTOMER view). */
  async listRetail(query: ListMarketplaceBatchesQuery): Promise<MarketplaceBatchResponse[]> {
    return this.listMarketplace('DISTRIBUTOR', query);
  }

  /**
   * Shared marketplace discovery query: only buyable batches (positive stock and
   * not yet expired) owned by the given role, FEFO (`expires_at ASC`), with
   * compute-on-read freshness so near-expiry markdown and filters stay accurate.
   * If `?destinationLga=` is provided, each listing is enriched with a
   * `transitAssessment` computed from the owner's LGA to the destination LGA.
   */
  private async listMarketplace(
    ownerRole: 'FARMER' | 'DISTRIBUTOR',
    query: ListMarketplaceBatchesQuery,
  ): Promise<MarketplaceBatchResponse[]> {
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const requireVerifiedDistributor = ownerRole === 'DISTRIBUTOR' && resolveRequireVerification();
    const rows = await this.batchesRepository.listMarketplace(
      ownerRole,
      {
        productId: query.productId,
        lga: query.lga,
        lgas: query.lgas,
        storageNeeds: query.storageNeeds,
        minQuantity: query.minQuantity,
        heritage: query.heritage,
      },
      now,
      requireVerifiedDistributor,
    );

    const breachCounts = await this.getRecentBreachCounts(
      rows.map((row) => row.batch.id),
      now,
    );

    const listings = rows.map((row) => {
      const temperatureBreachCount = breachCounts.get(row.batch.id) ?? 0;
      const base = toMarketplaceBatchResponse(row, {
        now,
        thresholds,
        temperatureBreachCount,
      });
      if (query.destinationLga) {
        const ownerLga = row.batch.lga;
        // Re-compute freshness hoursLeft from the batch row
        const freshness = computeBatchFreshness(
          {
            unitPriceKobo: row.batch.unitPriceKobo,
            expiresAt: row.batch.expiresAt,
            quantityAvailable: row.batch.quantityAvailable,
            storageNeeds: row.batch.storageNeeds as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM',
            actualStorage: row.batch.actualStorage as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM' | null,
            temperatureBreachCount,
          },
          now,
          thresholds,
        );
        const hoursLeft = freshness.hoursLeft;
        const assessment = computeTransitAssessment(ownerLga, query.destinationLga, hoursLeft);
        return {
          ...base,
          transitAssessment: {
            estimatedTransitHours: assessment.estimatedTransitHours,
            remainingAfterTransitHours: assessment.remainingAfterTransitHours,
            transitWarning: assessment.transitWarning,
          },
        } as MarketplaceBatchResponse;
      }
      return base;
    }) as MarketplaceBatchResponse[];

    let filtered = listings;

    if (query.lgas !== undefined && query.lgas.length > 0) {
      const allowed = new Set<string>(query.lgas);
      filtered = filtered.filter((listing) => allowed.has(listing.lga));
    }
    if (query.storageNeeds !== undefined) {
      filtered = filtered.filter((listing) => listing.storageNeeds === query.storageNeeds);
    }
    if (query.minQuantity !== undefined) {
      filtered = filtered.filter((listing) => listing.quantityAvailable >= query.minQuantity!);
    }
    if (query.spoilageRisk !== undefined) {
      filtered = filtered.filter((listing) => listing.spoilageRisk === query.spoilageRisk);
    }
    if (query.expiringSoon !== undefined) {
      // Filter on computed status so results always match the `freshnessStatus` field.
      filtered = filtered.filter((listing) =>
        query.expiringSoon
          ? listing.freshnessStatus === 'EXPIRING_SOON'
          : listing.freshnessStatus === 'FRESH',
      );
    }

    return filtered;
  }

  /**
   * List active own batches for the authenticated owner (FARMER or DISTRIBUTOR),
   * sorted by dispatchPriority urgency then expires_at ASC.
   * Returns batches enriched with transit assessment when a destination LGA is known.
   */
  async listDispatchQueue(
    ownerId: string,
    destinationLga?: string,
  ): Promise<(MarketplaceBatchResponse & { transitAssessment?: TransitAssessment })[] | never> {
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const dbRows = await this.batchesRepository.findByOwnerId(ownerId);
    const breachCounts = await this.getRecentBreachCounts(
      dbRows.map((row) => row.id),
      now,
    );
    const baseResponses = mapBatchResponses(dbRows, now, breachCounts);

    // Re-compute freshness per batch using the original DB rows (which have
    // storageNeeds/actualStorage) so computeBatchFreshness type-checks.
    const enriched = baseResponses.map((response, i) => {
      const dbBatch = dbRows[i];
      const freshness = computeBatchFreshness(
        {
          unitPriceKobo: dbBatch.unitPriceKobo,
          expiresAt: dbBatch.expiresAt,
          quantityAvailable: dbBatch.quantityAvailable,
          storageNeeds: dbBatch.storageNeeds as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM',
          actualStorage: dbBatch.actualStorage as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM' | null,
          temperatureBreachCount: breachCounts.get(dbBatch.id) ?? 0,
        },
        now,
        thresholds,
      );
      const assessment = computeTransitAssessment(
        dbBatch.lga,
        destinationLga ?? dbBatch.lga,
        freshness.hoursLeft,
      );
      return {
        ...response,
        hoursLeft: freshness.hoursLeft,
        freshnessStatus: freshness.freshnessStatus,
        freshnessScore: freshness.freshnessScore,
        spoilageRisk: freshness.spoilageRisk,
        dispatchPriority: freshness.dispatchPriority,
        transitAssessment: assessment,
      } as MarketplaceBatchResponse & { transitAssessment: TransitAssessment };
    });

    // Sort by dispatchPriority urgency (NORMAL < PRIORITY < URGENT < DO_NOT_DISPATCH)
    // then by expires_at ASC
    const priorityOrder: Record<string, number> = {
      NORMAL: 0,
      PRIORITY: 1,
      URGENT: 2,
      DO_NOT_DISPATCH: 3,
    };

    enriched.sort((a, b) => {
      const priorityA = priorityOrder[a.dispatchPriority];
      const priorityB = priorityOrder[b.dispatchPriority];
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      return a.expiresAt.getTime() - b.expiresAt.getTime();
    });

    return enriched as any;
  }

  /**
   * Follow `source_batch_id` back through the custody chain to the originating
   * farmer batch, reporting original LGA and untouched `harvestedAt`/`expiresAt`.
   * Guards against cycles and runaway chains defensively.
   */
  async getTraceability(id: string): Promise<TraceabilityResponse> {
    const rows: TraceabilityRow[] = [];
    const visited = new Set<string>();
    let currentId: string | null = id;

    while (currentId !== null) {
      if (visited.has(currentId)) {
        throw new ConflictException('Batch traceability chain contains a cycle');
      }
      if (rows.length >= MAX_TRACEABILITY_DEPTH) {
        throw new ConflictException(
          `Batch traceability chain exceeds the maximum depth of ${MAX_TRACEABILITY_DEPTH}`,
        );
      }
      visited.add(currentId);

      const row = await this.batchesRepository.findTraceabilityRowById(currentId);

      if (!row) {
        if (rows.length === 0) {
          throw new NotFoundException('Batch not found');
        }
        throw new ConflictException(`Source batch ${currentId} not found`);
      }

      rows.push(row);
      currentId = row.batch.sourceBatchId;
    }

    try {
      return buildTraceabilityResponse(rows);
    } catch (error) {
      if (error instanceof TraceabilityError) {
        if (error.code === 'BATCH_NOT_FOUND') {
          throw new NotFoundException(error.message);
        }
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }

  /** Fetch one batch with computed freshness fields and traceability source id. */
  async getById(id: string): Promise<BatchResponse> {
    const batch = await this.batchesRepository.findById(id);

    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    const now = new Date();
    const breachCounts = await this.getRecentBreachCounts([batch.id], now);
    return toBatchResponse(batch, {
      now,
      temperatureBreachCount: breachCounts.get(batch.id) ?? 0,
    });
  }

  /** Update price and/or quantity on an owned batch. Shelf-life timestamps stay immutable. */
  async update(
    id: string,
    ownerId: string,
    input: UpdateBatchInput,
    actorRole: UserRole = 'FARMER',
  ): Promise<BatchResponse> {
    const existing = await this.batchesRepository.findById(id);

    if (!existing) {
      throw new NotFoundException('Batch not found');
    }
    if (existing.ownerId !== ownerId) {
      throw new ForbiddenException('You can only update your own batches');
    }

    const now = new Date();
    const updates: {
      updatedAt: Date;
      unitPriceKobo?: number;
      quantityAvailable?: number;
    } = { updatedAt: now };
    if (input.unitPrice !== undefined) {
      updates.unitPriceKobo = ngnToKobo(input.unitPrice);
    }
    if (input.quantityAvailable !== undefined) {
      updates.quantityAvailable = input.quantityAvailable;
    }

    const updated = await this.batchesRepository.updateById(id, updates);

    if (!updated) {
      throw new NotFoundException('Batch not found');
    }

    await this.auditService.log({
      actorId: ownerId,
      actorRole,
      action: 'BATCH_UPDATED',
      entityType: 'batch',
      entityId: updated.id,
      metadata: {
        changedFields: Object.keys(input),
        quantityAvailable: updated.quantityAvailable,
        unitPriceKobo: updated.unitPriceKobo,
      },
    });

    const breachCounts = await this.getRecentBreachCounts([updated.id], now);
    return toBatchResponse(updated, {
      now,
      temperatureBreachCount: breachCounts.get(updated.id) ?? 0,
    });
  }
}
