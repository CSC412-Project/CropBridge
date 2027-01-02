import { Injectable, NotFoundException } from '@nestjs/common';
import {
  resolveFreshnessThresholds,
  resolveRecentBreachWindowStart,
} from '../batches/freshness.util';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { resolveRequireVerification } from '../distributors/distributor-verification';
import type { ListProductsQuery, ProductDetailQuery } from './product.schemas';
import { ProductsRepository } from './products.repository';
import {
  toProductResponse,
  toRetailBatchResponse,
  type ProductDetailResponse,
  type ProductResponse,
} from './products.util';

@Injectable()
export class ProductsService {
  constructor(
    private readonly productsRepository: ProductsRepository = new ProductsRepository(),
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
  ) {}

  /** List products with optional heritage, category, and text search filters. */
  async list(query: ListProductsQuery): Promise<ProductResponse[]> {
    const rows = await this.productsRepository.findAll(query);
    return rows.map(toProductResponse);
  }

  /**
   * Fetch one product with full heritage content and its currently buyable,
   * non-expired DISTRIBUTOR retail stock in FEFO order.
   */
  async getById(id: string, query: ProductDetailQuery): Promise<ProductDetailResponse> {
    const product = await this.productsRepository.findById(id);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const now = new Date();
    const retailRows = await this.productsRepository.findBuyableRetailStock(
      id,
      query.lga,
      now,
      resolveRequireVerification(),
    );
    const thresholds = resolveFreshnessThresholds();
    const breachCounts = await this.temperatureLogsRepository.findRecentBreachCountsByBatchIds(
      retailRows.map((row) => row.batch.id),
      resolveRecentBreachWindowStart(now),
    );
    const retailStock = retailRows.map((row) =>
      toRetailBatchResponse(row, {
        now,
        thresholds,
        temperatureBreachCount: breachCounts.get(row.batch.id) ?? 0,
      }),
    );

    return {
      ...toProductResponse(product),
      retailStock,
    };
  }
}
