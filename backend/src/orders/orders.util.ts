import {
  computeBatchFreshness,
  type FreshnessStatus,
  type FreshnessThresholds,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn } from '../common/currency';
import type { Order, OrderItem, OrderStatus, OrderType, PaymentMethod } from '../db/schema';

export type OrderQuoteErrorCode =
  'INVALID_ORDER' | 'BATCH_NOT_FOUND' | 'MIXED_SELLER' | 'EXPIRED' | 'INSUFFICIENT_STOCK';

/**
 * Pure pricing/validation failure raised while quoting an order. The service
 * maps these codes onto HTTP statuses (404/400/409) so the domain rules stay
 * testable without a database.
 */
export class OrderQuoteError extends Error {
  constructor(
    readonly code: OrderQuoteErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OrderQuoteError';
  }
}

/** Minimal locked batch shape required to price a wholesale order. */
export interface WholesaleQuoteBatch {
  id: string;
  ownerId: string;
  quantityAvailable: number;
  unitPriceKobo: number;
  expiresAt: Date;
}

export interface WholesaleQuoteItem {
  batchId: string;
  quantity: number;
}

export interface WholesaleQuoteLine {
  batchId: string;
  quantity: number;
  unitPriceAtPurchaseKobo: number;
  discountPercentApplied: number;
  lineTotalKobo: number;
  hoursLeft: number;
  freshnessStatus: FreshnessStatus;
}

export interface WholesaleQuote {
  lines: WholesaleQuoteLine[];
  totalAmountKobo: number;
}

export interface WholesaleQuoteOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
}

/**
 * Price and validate a wholesale order against already-locked batches.
 *
 * Enforces a single FARMER seller, non-expired stock, and sufficient quantity
 * while applying the compute-on-read near-expiry markdown. No IO: callers are
 * responsible for `SELECT ... FOR UPDATE` row locking inside a transaction.
 */
export function quoteWholesaleOrder(
  sellerId: string,
  items: readonly WholesaleQuoteItem[],
  lockedBatches: readonly WholesaleQuoteBatch[],
  options: WholesaleQuoteOptions = {},
): WholesaleQuote {
  if (!sellerId || items.length === 0) {
    throw new OrderQuoteError('INVALID_ORDER', 'An order requires a seller and at least one item');
  }

  const seenBatchIds = new Set<string>();
  const batchesById = new Map(lockedBatches.map((batch) => [batch.id, batch]));
  const lines: WholesaleQuoteLine[] = [];
  let totalAmountKobo = 0;

  for (const item of items) {
    if (seenBatchIds.has(item.batchId)) {
      throw new OrderQuoteError('INVALID_ORDER', 'Each batch may appear only once per order');
    }
    seenBatchIds.add(item.batchId);

    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new OrderQuoteError('INVALID_ORDER', 'quantity must be a positive integer');
    }

    const batch = batchesById.get(item.batchId);
    if (!batch) {
      throw new OrderQuoteError('BATCH_NOT_FOUND', `Batch ${item.batchId} not found`);
    }
    if (batch.ownerId !== sellerId) {
      throw new OrderQuoteError('MIXED_SELLER', 'All items must belong to the same FARMER seller');
    }

    const freshness = computeBatchFreshness(
      {
        unitPriceKobo: batch.unitPriceKobo,
        expiresAt: batch.expiresAt,
        quantityAvailable: batch.quantityAvailable,
      },
      options.now,
      options.thresholds,
    );

    if (freshness.hoursLeft <= 0) {
      throw new OrderQuoteError('EXPIRED', `Batch ${batch.id} has expired`);
    }
    if (item.quantity > batch.quantityAvailable) {
      throw new OrderQuoteError(
        'INSUFFICIENT_STOCK',
        `Insufficient stock for batch ${batch.id}: requested ${item.quantity}, available ${batch.quantityAvailable}`,
      );
    }

    const lineTotalKobo = freshness.effectiveUnitPriceKobo * item.quantity;
    totalAmountKobo += lineTotalKobo;
    lines.push({
      batchId: batch.id,
      quantity: item.quantity,
      unitPriceAtPurchaseKobo: freshness.effectiveUnitPriceKobo,
      discountPercentApplied: freshness.discountPercent,
      lineTotalKobo,
      hoursLeft: freshness.hoursLeft,
      freshnessStatus: freshness.freshnessStatus,
    });
  }

  return { lines, totalAmountKobo };
}

/** Raw JSON order item shape returned by order endpoints. */
export interface OrderItemResponse {
  id: string;
  batchId: string;
  quantity: number;
  unitPriceAtPurchaseKobo: number;
  unitPriceAtPurchase: number;
  discountPercentApplied: number;
  lineTotalKobo: number;
  lineTotal: number;
}

/** Raw JSON order shape returned by order endpoints (no `{ data }` envelope). */
export interface OrderResponse {
  id: string;
  orderType: OrderType;
  buyerId: string;
  sellerId: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod | null;
  currency: typeof CURRENCY;
  totalAmountKobo: number;
  totalAmount: number;
  deliveryLga: string;
  createdAt: Date;
  updatedAt: Date;
  items: OrderItemResponse[];
}

/** Map a persisted order item to the API shape with kobo and NGN amounts. */
export function toOrderItemResponse(item: OrderItem): OrderItemResponse {
  const lineTotalKobo = item.unitPriceAtPurchaseKobo * item.quantity;
  return {
    id: item.id,
    batchId: item.batchId,
    quantity: item.quantity,
    unitPriceAtPurchaseKobo: item.unitPriceAtPurchaseKobo,
    unitPriceAtPurchase: koboToNgn(item.unitPriceAtPurchaseKobo),
    discountPercentApplied: item.discountPercentApplied,
    lineTotalKobo,
    lineTotal: koboToNgn(lineTotalKobo),
  };
}

/** Map a persisted order plus its items to the raw JSON API shape. */
export function toOrderResponse(order: Order, items: readonly OrderItem[]): OrderResponse {
  return {
    id: order.id,
    orderType: order.orderType,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    status: order.status,
    paymentMethod: order.paymentMethod ?? null,
    currency: CURRENCY,
    totalAmountKobo: order.totalAmountKobo,
    totalAmount: koboToNgn(order.totalAmountKobo),
    deliveryLga: order.deliveryLga,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: items.map(toOrderItemResponse),
  };
}
