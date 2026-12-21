import {
  computeBatchFreshness,
  type FreshnessStatus,
  type FreshnessThresholds,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn } from '../common/currency';
import type {
  NewBatch,
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  PaymentMethod,
  UserRole,
} from '../db/schema';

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

export type OrderTransitionErrorCode =
  'ORDER_NOT_WHOLESALE' | 'ACTOR_NOT_ALLOWED' | 'INVALID_TRANSITION';

/**
 * Pure lifecycle failure raised while validating an order status transition.
 * The service maps these codes onto HTTP statuses (400/403/409).
 */
export class OrderTransitionError extends Error {
  constructor(
    readonly code: OrderTransitionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OrderTransitionError';
  }
}

export type OrderTransitionSideEffect = 'NONE' | 'SPAWN_CHILD_BATCHES' | 'RESTORE_STOCK';

export interface WholesaleTransitionInput {
  order: Pick<Order, 'orderType' | 'status' | 'buyerId' | 'sellerId'>;
  actorId: string;
  actorRole: UserRole;
  targetStatus: OrderStatus;
}

export interface WholesaleTransitionResult {
  nextStatus: OrderStatus;
  sideEffect: OrderTransitionSideEffect;
}

const SELLER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

const BUYER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CANCELLED'],
  CONFIRMED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

/**
 * Validate a wholesale order status transition for the acting user.
 *
 * - FARMER seller: PENDING->CONFIRMED, CONFIRMED->DELIVERED, PENDING->CANCELLED,
 *   CONFIRMED->CANCELLED
 * - DISTRIBUTOR buyer: PENDING->CANCELLED, CONFIRMED->DELIVERED
 *
 * Terminal states (DELIVERED/CANCELLED) and same-state requests are rejected so
 * stock restoration and child batch spawning can never run twice.
 */
export function resolveWholesaleStatusTransition(
  input: WholesaleTransitionInput,
): WholesaleTransitionResult {
  if (input.order.orderType !== 'WHOLESALE') {
    throw new OrderTransitionError(
      'ORDER_NOT_WHOLESALE',
      'Only wholesale orders can transition through this endpoint',
    );
  }

  const isFarmerSeller = input.actorRole === 'FARMER' && input.actorId === input.order.sellerId;
  const isDistributorBuyer =
    input.actorRole === 'DISTRIBUTOR' && input.actorId === input.order.buyerId;

  if (!isFarmerSeller && !isDistributorBuyer) {
    throw new OrderTransitionError(
      'ACTOR_NOT_ALLOWED',
      'Only the FARMER seller or DISTRIBUTOR buyer may update this order status',
    );
  }

  const allowed = isFarmerSeller
    ? SELLER_TRANSITIONS[input.order.status]
    : BUYER_TRANSITIONS[input.order.status];

  if (!allowed.includes(input.targetStatus)) {
    throw new OrderTransitionError(
      'INVALID_TRANSITION',
      `Cannot transition order from ${input.order.status} to ${input.targetStatus}`,
    );
  }

  const sideEffect: OrderTransitionSideEffect =
    input.targetStatus === 'DELIVERED'
      ? 'SPAWN_CHILD_BATCHES'
      : input.targetStatus === 'CANCELLED'
        ? 'RESTORE_STOCK'
        : 'NONE';

  return { nextStatus: input.targetStatus, sideEffect };
}

export interface ChildBatchSource {
  id: string;
  productId: string;
  unit: string;
  harvestedAt: Date;
  expiresAt: Date;
}

export interface ChildBatchOrderItem {
  batchId: string;
  quantity: number;
  unitPriceAtPurchaseKobo: number;
}

export interface ChildBatchOwner {
  id: string;
  lga: string;
}

/**
 * Build a distributor-owned child batch row for a delivered wholesale order
 * item. Traceability is non-resetting: `sourceBatchId`, `harvestedAt` and
 * `expiresAt` are copied verbatim from the farmer's batch; only ownership, LGA,
 * quantity and purchase price change.
 */
export function buildWholesaleChildBatch(
  item: ChildBatchOrderItem,
  sourceBatch: ChildBatchSource,
  distributor: ChildBatchOwner,
  now: Date = new Date(),
): NewBatch {
  return {
    productId: sourceBatch.productId,
    ownerId: distributor.id,
    sourceBatchId: sourceBatch.id,
    lga: distributor.lga,
    unit: sourceBatch.unit,
    quantityAvailable: item.quantity,
    unitPriceKobo: item.unitPriceAtPurchaseKobo,
    harvestedAt: new Date(sourceBatch.harvestedAt.getTime()),
    expiresAt: new Date(sourceBatch.expiresAt.getTime()),
    createdAt: now,
    updatedAt: now,
  };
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
