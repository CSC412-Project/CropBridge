import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, ilike, or, sql, type SQL } from 'drizzle-orm';
import type { MarketplaceBatchRow } from '../batches/batches.util';
import { DatabaseService } from '../db/database.service';
import { batches, distributorProfiles, products, user, type Product } from '../db/schema';
import { escapeLikePattern } from '../products/products.util';
import type { SearchQuery } from './search.schemas';
import { PRODUCTS_FTS_VECTOR_SQL } from './search.util';

export interface ProductSearchResult {
  total: number;
  items: Product[];
}

/** Persistence layer for unified full-text search across products and batches. */
@Injectable()
export class SearchRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  private buildProductConditions(
    query: Pick<SearchQuery, 'q' | 'heritage' | 'category' | 'inSeasonNow'>,
    currentMonth: number,
  ): SQL[] {
    const conditions: SQL[] = [];

    if (query.q !== undefined) {
      conditions.push(sql`${PRODUCTS_FTS_VECTOR_SQL} @@ plainto_tsquery('english', ${query.q})`);
    }
    if (query.heritage !== undefined) {
      conditions.push(eq(products.isHeritage, query.heritage));
    }
    if (query.category !== undefined) {
      conditions.push(ilike(products.category, escapeLikePattern(query.category)));
    }
    if (query.inSeasonNow === true) {
      const seasonCondition = or(
        sql`lower(coalesce(${products.seasonType}, 'year_round')) = 'year_round'`,
        sql`${currentMonth} = ANY(coalesce(${products.peakSeasons}, '{}'::integer[]))`,
      );
      if (seasonCondition) {
        conditions.push(seasonCondition);
      }
    }

    return conditions;
  }

  async searchProducts(query: SearchQuery, currentMonth: number): Promise<ProductSearchResult> {
    const conditions = this.buildProductConditions(query, currentMonth);
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [countRow] = await this.database.db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .where(whereClause);

    const baseQuery = this.database.db.select().from(products).where(whereClause);
    const items =
      query.q !== undefined
        ? await baseQuery
            .orderBy(
              desc(
                sql`ts_rank(${PRODUCTS_FTS_VECTOR_SQL}, plainto_tsquery('english', ${query.q}))`,
              ),
              asc(products.name),
            )
            .limit(query.limit)
            .offset(offset)
        : await baseQuery.orderBy(asc(products.name)).limit(query.limit).offset(offset);

    return {
      total: countRow?.total ?? 0,
      items,
    };
  }

  async findBatchCandidates(
    query: SearchQuery,
    now: Date,
    currentMonth: number,
    requireVerifiedDistributor: boolean,
  ): Promise<MarketplaceBatchRow[]> {
    const conditions: SQL[] = [
      eq(user.role, 'DISTRIBUTOR'),
      gt(batches.quantityAvailable, 0),
      gt(batches.expiresAt, now),
      sql`coalesce(${batches.isFlagged}, false) = false`,
      ...this.buildProductConditions(query, currentMonth),
    ];

    if (requireVerifiedDistributor) {
      conditions.push(eq(user.isSuspended, false));
      conditions.push(eq(distributorProfiles.verificationStatus, 'VERIFIED'));
    }
    if (query.lga !== undefined) {
      conditions.push(eq(batches.lga, query.lga));
    }
    if (query.storageNeeds !== undefined) {
      conditions.push(eq(batches.storageNeeds, query.storageNeeds));
    }

    return this.database.db
      .select({
        batch: batches,
        ownerName: user.name,
        product: products,
      })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .innerJoin(products, eq(batches.productId, products.id))
      .leftJoin(distributorProfiles, eq(distributorProfiles.userId, user.id))
      .where(and(...conditions))
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt));
  }
}
