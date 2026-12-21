import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gt, ilike, or, type SQL } from 'drizzle-orm';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { getDb } from '../db';
import { batches, products, user } from '../db/schema';
import type { ListProductsQuery, ProductDetailQuery } from './product.schemas';
import {
  escapeLikePattern,
  toProductResponse,
  toRetailBatchResponse,
  type ProductDetailResponse,
  type ProductResponse,
} from './products.util';

@Injectable()
export class ProductsService {
  /** List products with optional heritage, category, and text search filters. */
  async list(query: ListProductsQuery): Promise<ProductResponse[]> {
    const db = getDb();
    const conditions: SQL[] = [];

    if (query.heritage !== undefined) {
      conditions.push(eq(products.isHeritage, query.heritage));
    }
    if (query.category !== undefined) {
      conditions.push(ilike(products.category, escapeLikePattern(query.category)));
    }
    if (query.search !== undefined) {
      const pattern = `%${escapeLikePattern(query.search)}%`;
      const searchCondition = or(
        ilike(products.name, pattern),
        ilike(products.localName, pattern),
        ilike(products.category, pattern),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    const rows = await db
      .select()
      .from(products)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(products.name));

    return rows.map(toProductResponse);
  }

  /**
   * Fetch one product with full heritage content and its currently buyable,
   * non-expired DISTRIBUTOR retail stock in FEFO order.
   */
  async getById(id: string, query: ProductDetailQuery): Promise<ProductDetailResponse> {
    const db = getDb();
    const [product] = await db.select().from(products).where(eq(products.id, id)).limit(1);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const now = new Date();
    const retailConditions: SQL[] = [
      eq(batches.productId, id),
      eq(user.role, 'DISTRIBUTOR'),
      gt(batches.quantityAvailable, 0),
      gt(batches.expiresAt, now),
    ];
    if (query.lga !== undefined) {
      retailConditions.push(eq(batches.lga, query.lga));
    }

    const retailRows = await db
      .select({
        batch: batches,
        ownerName: user.name,
      })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .where(and(...retailConditions))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt));

    const thresholds = resolveFreshnessThresholds();
    const retailStock = retailRows.map((row) => toRetailBatchResponse(row, { now, thresholds }));

    return {
      ...toProductResponse(product),
      retailStock,
    };
  }
}
