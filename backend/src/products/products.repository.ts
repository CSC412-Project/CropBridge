import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, ilike, or, sql, type SQL } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  batches,
  distributorProfiles,
  products,
  user,
  type Batch,
  type Product,
} from '../db/schema';
import type { ListProductsQuery } from './product.schemas';
import { escapeLikePattern } from './products.util';

export interface RetailStockRow {
  batch: Batch;
  ownerName: string;
}

/** Persistence access for products and their linked distributor retail stock. */
@Injectable()
export class ProductsRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findAll(filters: ListProductsQuery): Promise<Product[]> {
    const conditions: SQL[] = [];

    if (filters.heritage !== undefined) {
      conditions.push(eq(products.isHeritage, filters.heritage));
    }
    if (filters.category !== undefined) {
      conditions.push(ilike(products.category, escapeLikePattern(filters.category)));
    }
    if (filters.search !== undefined) {
      const pattern = `%${escapeLikePattern(filters.search)}%`;
      const searchCondition = or(
        ilike(products.name, pattern),
        ilike(products.localName, pattern),
        ilike(products.category, pattern),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    return this.database.db
      .select()
      .from(products)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(products.name));
  }

  async findById(id: string): Promise<Product | undefined> {
    const [product] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    return product;
  }

  async findBuyableRetailStock(
    productId: string,
    lga: string | undefined,
    now: Date,
    requireVerifiedDistributor = false,
  ): Promise<RetailStockRow[]> {
    const conditions: SQL[] = [
      eq(batches.productId, productId),
      eq(user.role, 'DISTRIBUTOR'),
      gt(batches.quantityAvailable, 0),
      gt(batches.expiresAt, now),
      sql`coalesce(${batches.isFlagged}, false) = false`,
    ];
    if (requireVerifiedDistributor) {
      conditions.push(eq(user.isSuspended, false));
      conditions.push(eq(distributorProfiles.verificationStatus, 'VERIFIED'));
    }
    if (lga !== undefined) {
      conditions.push(eq(batches.lga, lga));
    }

    return this.database.db
      .select({
        batch: batches,
        ownerName: user.name,
      })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .leftJoin(distributorProfiles, eq(distributorProfiles.userId, user.id))
      .where(and(...conditions))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt));
  }
}
