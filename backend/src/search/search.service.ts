import { Injectable } from '@nestjs/common';
import {
  resolveFreshnessThresholds,
  resolveRecentBreachWindowStart,
} from '../batches/freshness.util';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { resolveRequireVerification } from '../distributors/distributor-verification';
import { toProductResponse } from '../products/products.util';
import { SearchRepository } from './search.repository';
import type { SearchQuery } from './search.schemas';
import {
  buildSearchResponse,
  filterAndPaginateSearchBatches,
  type UnifiedSearchResponse,
} from './search.util';

/** Unified full-text search service across products and buyable retail batches. */
@Injectable()
export class SearchService {
  constructor(
    private readonly searchRepository: SearchRepository,
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
  ) {}

  async search(query: SearchQuery, now: Date = new Date()): Promise<UnifiedSearchResponse> {
    const currentMonth = now.getUTCMonth() + 1;
    const includeProducts = query.type === 'all' || query.type === 'products';
    const includeBatches = query.type === 'all' || query.type === 'batches';

    const [productResult, batchCandidates] = await Promise.all([
      includeProducts
        ? this.searchRepository.searchProducts(query, currentMonth)
        : Promise.resolve({ total: 0, items: [] }),
      includeBatches
        ? this.searchRepository.findBatchCandidates(
            query,
            now,
            currentMonth,
            resolveRequireVerification(),
          )
        : Promise.resolve([]),
    ]);

    const breachCounts =
      includeBatches && batchCandidates.length > 0
        ? await this.temperatureLogsRepository.findRecentBreachCountsByBatchIds(
            batchCandidates.map((row) => row.batch.id),
            resolveRecentBreachWindowStart(now),
          )
        : undefined;

    const batchesResult = includeBatches
      ? filterAndPaginateSearchBatches(batchCandidates, query, {
          now,
          thresholds: resolveFreshnessThresholds(),
          temperatureBreachCounts: breachCounts,
        })
      : { total: 0, items: [] };

    return buildSearchResponse(
      query,
      {
        total: productResult.total,
        items: productResult.items.map(toProductResponse),
      },
      batchesResult,
    );
  }
}
