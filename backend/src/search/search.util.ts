import { sql } from 'drizzle-orm';
import {
  toMarketplaceBatchResponse,
  type MarketplaceBatchResponse,
  type MarketplaceBatchRow,
} from '../batches/batches.util';
import { resolveFreshnessThresholds, type FreshnessThresholds } from '../batches/freshness.util';
import { ngnToKobo } from '../common/currency';
import { products, type Product } from '../db/schema';
import type { ProductResponse } from '../products/products.util';
import type { SearchQuery } from './search.schemas';

/**
 * Matches the PostgreSQL GIN expression index `products_search_fts_idx`
 * verbatim so the planner can use the index for full-text queries.
 */
export const PRODUCTS_FTS_VECTOR_SQL = sql`to_tsvector('english', coalesce(${products.name}, '') || ' ' || coalesce(${products.localName}, '') || ' ' || coalesce(${products.category}, '') || ' ' || coalesce(${products.story}, '') || ' ' || coalesce(${products.nutritionalNotes}, '') || ' ' || coalesce(${products.culinaryUses}, ''))`;

/** Raw JSON paginated response returned by `GET /api/v1/search`. */
export interface UnifiedSearchResponse {
  query: string | null;
  page: number;
  limit: number;
  productsTotal: number;
  batchesTotal: number;
  products: ProductResponse[];
  batches: MarketplaceBatchResponse[];
}

export interface SearchBatchFilterOptions {
  now?: Date;
  thresholds?: FreshnessThresholds;
  temperatureBreachCounts?: ReadonlyMap<string, number>;
}

/** Determine whether a product is in season for the given calendar month (1..12). */
export function isProductInSeason(
  product: Pick<Product, 'seasonType' | 'peakSeasons'>,
  month: number,
): boolean {
  if ((product.seasonType ?? 'year_round').toLowerCase() === 'year_round') {
    return true;
  }
  const seasons = product.peakSeasons ?? [];
  return seasons.includes(month);
}

/**
 * Enrich candidate batch rows with live freshness, apply computed filters
 * (`spoilageRisk`, `expiringSoon`, `minPrice`, `maxPrice` against effective
 * post-markdown price), preserve FEFO ordering, and paginate in memory.
 */
export function filterAndPaginateSearchBatches(
  rows: MarketplaceBatchRow[],
  query: Pick<
    SearchQuery,
    'spoilageRisk' | 'expiringSoon' | 'minPrice' | 'maxPrice' | 'page' | 'limit'
  >,
  options: SearchBatchFilterOptions = {},
): { total: number; items: MarketplaceBatchResponse[] } {
  const now = options.now ?? new Date();
  const thresholds = options.thresholds ?? resolveFreshnessThresholds();
  const minPriceKobo = query.minPrice !== undefined ? ngnToKobo(query.minPrice) : undefined;
  const maxPriceKobo = query.maxPrice !== undefined ? ngnToKobo(query.maxPrice) : undefined;

  const filtered = rows
    .map((row) =>
      toMarketplaceBatchResponse(row, {
        now,
        thresholds,
        temperatureBreachCount: options.temperatureBreachCounts?.get(row.batch.id) ?? 0,
      }),
    )
    .filter((batch) => {
      if (!batch.isBuyable) {
        return false;
      }
      if (query.expiringSoon === true && batch.freshnessStatus !== 'EXPIRING_SOON') {
        return false;
      }
      if (query.expiringSoon === false && batch.freshnessStatus === 'EXPIRING_SOON') {
        return false;
      }
      if (query.spoilageRisk !== undefined && batch.spoilageRisk !== query.spoilageRisk) {
        return false;
      }
      if (minPriceKobo !== undefined && batch.effectiveUnitPriceKobo < minPriceKobo) {
        return false;
      }
      if (maxPriceKobo !== undefined && batch.effectiveUnitPriceKobo > maxPriceKobo) {
        return false;
      }
      return true;
    })
    .sort((left, right) => {
      const expiryDiff = left.expiresAt.getTime() - right.expiresAt.getTime();
      if (expiryDiff !== 0) {
        return expiryDiff;
      }
      return left.createdAt.getTime() - right.createdAt.getTime();
    });

  const offset = (query.page - 1) * query.limit;
  return {
    total: filtered.length,
    items: filtered.slice(offset, offset + query.limit),
  };
}

/** Assemble the raw JSON payload for `GET /api/v1/search`. */
export function buildSearchResponse(
  query: Pick<SearchQuery, 'q' | 'page' | 'limit'>,
  productsResult: { total: number; items: ProductResponse[] },
  batchesResult: { total: number; items: MarketplaceBatchResponse[] },
): UnifiedSearchResponse {
  return {
    query: query.q ?? null,
    page: query.page,
    limit: query.limit,
    productsTotal: productsResult.total,
    batchesTotal: batchesResult.total,
    products: productsResult.items,
    batches: batchesResult.items,
  };
}
