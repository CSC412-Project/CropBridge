import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, gte, inArray, sql, type SQL } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  batches,
  distributorProfiles,
  products,
  user,
  type Batch,
  type NewBatch,
  type UserRole,
} from '../db/schema';
import type { MarketplaceBatchRow, TraceabilityRow } from './batches.util';

export interface MarketplaceBatchFilters {
  productId?: string;
  lga?: string;
  lgas?: readonly string[];
  storageNeeds?: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
  minQuantity?: number;
  heritage?: boolean;
}

export interface BatchUpdateValues {
  updatedAt: Date;
  unitPriceKobo?: number;
  quantityAvailable?: number;
}

/** Persistence access for perishable batch inventory and custody chains. */
@Injectable()
export class BatchesRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findById(id: string): Promise<Batch | undefined> {
    const [batch] = await this.database.db
      .select()
      .from(batches)
      .where(eq(batches.id, id))
      .limit(1);
    return batch;
  }

  async findByOwnerId(ownerId: string): Promise<Batch[]> {
    return this.database.db
      .select()
      .from(batches)
      .where(eq(batches.ownerId, ownerId))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt));
  }

  async insert(values: NewBatch): Promise<Batch | undefined> {
    const [created] = await this.database.db.insert(batches).values(values).returning();
    return created;
  }

  async updateById(id: string, values: BatchUpdateValues): Promise<Batch | undefined> {
    const [updated] = await this.database.db
      .update(batches)
      .set(values)
      .where(eq(batches.id, id))
      .returning();
    return updated;
  }

  async listMarketplace(
    ownerRole: Extract<UserRole, 'FARMER' | 'DISTRIBUTOR'>,
    filters: MarketplaceBatchFilters,
    now: Date,
    requireVerifiedDistributor = false,
  ): Promise<MarketplaceBatchRow[]> {
    const conditions: SQL[] = [
      eq(user.role, ownerRole),
      gt(batches.quantityAvailable, 0),
      gt(batches.expiresAt, now),
      sql`coalesce(${batches.isFlagged}, false) = false`,
    ];
    if (ownerRole === 'DISTRIBUTOR' && requireVerifiedDistributor) {
      conditions.push(eq(user.isSuspended, false));
      conditions.push(eq(distributorProfiles.verificationStatus, 'VERIFIED'));
    }

    if (filters.productId !== undefined) {
      conditions.push(eq(batches.productId, filters.productId));
    }
    if (filters.lga !== undefined) {
      conditions.push(eq(batches.lga, filters.lga));
    }
    if (filters.lgas !== undefined && filters.lgas.length > 0) {
      conditions.push(inArray(batches.lga, [...filters.lgas]));
    }
    if (filters.storageNeeds !== undefined) {
      conditions.push(eq(batches.storageNeeds, filters.storageNeeds));
    }
    if (filters.minQuantity !== undefined) {
      conditions.push(gte(batches.quantityAvailable, filters.minQuantity));
    }
    if (filters.heritage !== undefined) {
      conditions.push(eq(products.isHeritage, filters.heritage));
    }

    return this.database.db
      .select({ batch: batches, ownerName: user.name, product: products })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .leftJoin(distributorProfiles, eq(distributorProfiles.userId, user.id))
      .innerJoin(products, eq(batches.productId, products.id))
      .where(and(...conditions))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt), asc(batches.id));
  }

  async findTraceabilityRowById(batchId: string): Promise<TraceabilityRow | undefined> {
    const [row] = await this.database.db
      .select({
        batch: batches,
        ownerName: user.name,
        ownerRole: user.role,
        productName: products.name,
        productLocalName: products.localName,
      })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .innerJoin(products, eq(batches.productId, products.id))
      .where(eq(batches.id, batchId))
      .limit(1);
    return row;
  }
}
