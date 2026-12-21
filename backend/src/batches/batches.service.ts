import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, type SQL } from 'drizzle-orm';
import { ngnToKobo } from '../common/currency';
import { getDb } from '../db';
import { batches, products, user } from '../db/schema';
import type {
  CreateBatchInput,
  ListMarketplaceBatchesQuery,
  UpdateBatchInput,
} from './batch.schemas';
import {
  mapBatchResponses,
  resolveBatchTimeline,
  toBatchResponse,
  toMarketplaceBatchResponse,
  type BatchResponse,
  type MarketplaceBatchResponse,
} from './batches.util';
import { resolveFreshnessThresholds } from './freshness.util';

@Injectable()
export class BatchesService {
  /** Create a farmer-owned batch, defaulting expiry from the product shelf life. */
  async create(ownerId: string, input: CreateBatchInput): Promise<BatchResponse> {
    const db = getDb();
    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, input.productId))
      .limit(1);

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

    const [created] = await db
      .insert(batches)
      .values({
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
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create batch');
    }

    return toBatchResponse(created, { now });
  }

  /** List all batches owned by the current user, including expired history. */
  async listMine(ownerId: string): Promise<BatchResponse[]> {
    const db = getDb();
    const rows = await db
      .select()
      .from(batches)
      .where(eq(batches.ownerId, ownerId))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt));

    return mapBatchResponses(rows);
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
   */
  private async listMarketplace(
    ownerRole: 'FARMER' | 'DISTRIBUTOR',
    query: ListMarketplaceBatchesQuery,
  ): Promise<MarketplaceBatchResponse[]> {
    const db = getDb();
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const conditions: SQL[] = [
      eq(user.role, ownerRole),
      gt(batches.quantityAvailable, 0),
      gt(batches.expiresAt, now),
    ];

    if (query.productId !== undefined) {
      conditions.push(eq(batches.productId, query.productId));
    }
    if (query.lga !== undefined) {
      conditions.push(eq(batches.lga, query.lga));
    }
    if (query.heritage !== undefined) {
      conditions.push(eq(products.isHeritage, query.heritage));
    }

    const rows = await db
      .select({ batch: batches, ownerName: user.name, product: products })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .innerJoin(products, eq(batches.productId, products.id))
      .where(and(...conditions))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt), asc(batches.id));

    const listings = rows.map((row) => toMarketplaceBatchResponse(row, { now, thresholds }));
    if (query.expiringSoon === undefined) {
      return listings;
    }

    // Filter on computed status so results always match the `freshnessStatus` field.
    return listings.filter((listing) =>
      query.expiringSoon
        ? listing.freshnessStatus === 'EXPIRING_SOON'
        : listing.freshnessStatus === 'FRESH',
    );
  }

  /** Fetch one batch with computed freshness fields and traceability source id. */
  async getById(id: string): Promise<BatchResponse> {
    const db = getDb();
    const [batch] = await db.select().from(batches).where(eq(batches.id, id)).limit(1);

    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    return toBatchResponse(batch);
  }

  /** Update price and/or quantity on an owned batch. Shelf-life timestamps stay immutable. */
  async update(id: string, ownerId: string, input: UpdateBatchInput): Promise<BatchResponse> {
    const db = getDb();
    const [existing] = await db.select().from(batches).where(eq(batches.id, id)).limit(1);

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

    const [updated] = await db.update(batches).set(updates).where(eq(batches.id, id)).returning();

    if (!updated) {
      throw new NotFoundException('Batch not found');
    }

    return toBatchResponse(updated, { now });
  }
}
