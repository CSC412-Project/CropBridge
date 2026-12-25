import { Injectable, NotFoundException } from '@nestjs/common';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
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
  constructor(private readonly productsRepository: ProductsRepository = new ProductsRepository()) {}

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
    const retailRows = await this.productsRepository.findBuyableRetailStock(id, query.lga, now);
    const thresholds = resolveFreshnessThresholds();
    const retailStock = retailRows.map((row) => toRetailBatchResponse(row, { now, thresholds }));

    return {
      ...toProductResponse(product),
      retailStock,
    };
  }
}
