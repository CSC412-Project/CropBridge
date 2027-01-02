import type { Batch } from '../db/schema';
import type { Product } from '../db/schema/products';
import {
  computeBatchFreshness,
  type BatchFreshness,
  type FreshnessThresholds,
} from '../batches/freshness.util';

/** Raw JSON product shape returned by `/api/v1/products` endpoints. */
export interface ProductResponse {
  id: string;
  name: string;
  localName: string | null;
  category: string;
  imageUrl: string | null;
  isHeritage: boolean;
  story: string | null;
  prepGuide: string | null;
  storageTips: string | null;
  defaultShelfLifeHours: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Buyable distributor retail stock linked from a product detail page. */
export interface RetailBatchResponse extends BatchFreshness {
  id: string;
  productId: string;
  ownerId: string;
  ownerName: string;
  sourceBatchId: string | null;
  lga: string;
  unit: string;
  quantityAvailable: number;
  harvestedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** Product detail response including heritage content and linked retail stock. */
export interface ProductDetailResponse extends ProductResponse {
  retailStock: RetailBatchResponse[];
}

export interface RetailBatchRow {
  batch: Batch;
  ownerName: string;
}

export interface RetailResponseOptions {
  now?: Date;
  thresholds?: FreshnessThresholds;
  temperatureBreachCount?: number;
}

/** Map a Drizzle product row to the raw JSON API shape. */
export function toProductResponse(product: Product): ProductResponse {
  return {
    id: product.id,
    name: product.name,
    localName: product.localName,
    category: product.category,
    imageUrl: product.imageUrl,
    isHeritage: product.isHeritage,
    story: product.story,
    prepGuide: product.prepGuide,
    storageTips: product.storageTips,
    defaultShelfLifeHours: product.defaultShelfLifeHours,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

/** Map a distributor batch row to the retail stock shape with freshness fields. */
export function toRetailBatchResponse(
  row: RetailBatchRow,
  options: RetailResponseOptions = {},
): RetailBatchResponse {
  const { batch } = row;
  const freshness = computeBatchFreshness(
    {
      unitPriceKobo: batch.unitPriceKobo,
      expiresAt: batch.expiresAt,
      quantityAvailable: batch.quantityAvailable,
      storageNeeds: batch.storageNeeds as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM',
      actualStorage: batch.actualStorage as 'AMBIENT' | 'CHILLED' | 'COOL_ROOM' | null,
      temperatureBreachCount: options.temperatureBreachCount ?? 0,
    },
    options.now,
    options.thresholds,
  );

  return {
    id: batch.id,
    productId: batch.productId,
    ownerId: batch.ownerId,
    ownerName: row.ownerName,
    sourceBatchId: batch.sourceBatchId,
    lga: batch.lga,
    unit: batch.unit,
    quantityAvailable: batch.quantityAvailable,
    harvestedAt: batch.harvestedAt,
    expiresAt: batch.expiresAt,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    ...freshness,
  };
}

/** Escape LIKE/ILIKE wildcard characters so user search text matches literally. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
