import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { ngnToKobo } from '../common/currency';
import { getDb } from '../db';
import { batches, products } from '../db/schema';
import type { UpdateBatchInput, CreateBatchInput } from './batch.schemas';
import {
  mapBatchResponses,
  resolveBatchTimeline,
  toBatchResponse,
  type BatchResponse,
} from './batches.util';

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
