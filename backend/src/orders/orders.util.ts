import {
  computeBatchFreshness,
  type FreshnessStatus,
  type FreshnessThresholds,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn, MAX_POSTGRES_INTEGER } from '../common/currency';
import { computeTransitAssessment, type TransitAssessment } from '../common/transit-matrix';
import type {
  NewBatch,
  NewOrderStatusEvent,
  Order,
  OrderItem,
  OrderStatus,
  OrderStatusEvent,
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
  lga: string;
  quantityAvailable: number;
  unitPriceKobo: number;
  expiresAt: Date;
  isFlagged?: boolean | null;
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
  transitAssessment?: TransitAssessment;
}

export interface WholesaleQuote {
  lines: WholesaleQuoteLine[];
  totalAmountKobo: number;
}

export interface WholesaleQuoteOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
}

/** Generic aliases for the wholesale quote shapes (shared by retail quoting). */
export type OrderQuoteBatch = WholesaleQuoteBatch;
export type OrderQuoteItem = WholesaleQuoteItem;
export type OrderQuoteLine = WholesaleQuoteLine;
export type OrderQuote = WholesaleQuote;
export type OrderQuoteOptions = WholesaleQuoteOptions;

/**
 * Shared pricing/validation core for both order tiers. Enforces a single seller,
 * non-expired stock, and sufficient quantity while applying the compute-on-read
 * near-expiry markdown. No IO: callers are responsible for `SELECT ... FOR
 * UPDATE` row locking inside a transaction.
 */
function quoteOrderForSeller(
  sellerId: string,
  items: readonly WholesaleQuoteItem[],
  lockedBatches: readonly WholesaleQuoteBatch[],
  options: WholesaleQuoteOptions,
  sellerLabel: 'FARMER' | 'DISTRIBUTOR',
  deliveryLga?: string,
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
      throw new OrderQuoteError(
        'MIXED_SELLER',
        `All items must belong to the same ${sellerLabel} seller`,
      );
    }

    const freshness = computeBatchFreshness(
      {
        unitPriceKobo: batch.unitPriceKobo,
        expiresAt: batch.expiresAt,
        quantityAvailable: batch.quantityAvailable,
        storageNeeds: 'AMBIENT',
        actualStorage: null,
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
    if (!Number.isSafeInteger(lineTotalKobo) || lineTotalKobo > MAX_POSTGRES_INTEGER) {
      throw new OrderQuoteError('INVALID_ORDER', 'Order line total exceeds the supported maximum');
    }
    totalAmountKobo += lineTotalKobo;
    if (!Number.isSafeInteger(totalAmountKobo) || totalAmountKobo > MAX_POSTGRES_INTEGER) {
      throw new OrderQuoteError(
        'INVALID_ORDER',
        'Order total exceeds the supported maximum',
      );
    }

    const transitAssessment = deliveryLga
      ? computeTransitAssessment(batch.lga, deliveryLga, freshness.hoursLeft)
      : undefined;

    lines.push({
      batchId: batch.id,
      quantity: item.quantity,
      unitPriceAtPurchaseKobo: freshness.effectiveUnitPriceKobo,
      discountPercentApplied: freshness.discountPercent,
      lineTotalKobo,
      hoursLeft: freshness.hoursLeft,
      freshnessStatus: freshness.freshnessStatus,
      transitAssessment,
    });
  }

  return { lines, totalAmountKobo };
}

/**
 * Price and validate a wholesale order (DISTRIBUTOR buys from one FARMER seller)
 * against already-locked batches.
 */
export function quoteWholesaleOrder(
  sellerId: string,
  items: readonly WholesaleQuoteItem[],
  lockedBatches: readonly WholesaleQuoteBatch[],
  options: WholesaleQuoteOptions = {},
  deliveryLga?: string,
): WholesaleQuote {
  return quoteOrderForSeller(sellerId, items, lockedBatches, options, 'FARMER', deliveryLga);
}

/**
 * Price and validate a retail order (CUSTOMER buys from one DISTRIBUTOR seller)
 * against already-locked batches. End users never buy straight from farmers.
 */
export function quoteRetailOrder(
  sellerId: string,
  items: readonly WholesaleQuoteItem[],
  lockedBatches: readonly WholesaleQuoteBatch[],
  options: WholesaleQuoteOptions = {},
  deliveryLga?: string,
): WholesaleQuote {
  return quoteOrderForSeller(sellerId, items, lockedBatches, options, 'DISTRIBUTOR', deliveryLga);
}

export type OrderTransitionErrorCode =
  'ORDER_NOT_WHOLESALE' | 'ORDER_TYPE_NOT_SUPPORTED' | 'ACTOR_NOT_ALLOWED' | 'INVALID_TRANSITION';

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

/** Generic aliases shared by wholesale and retail lifecycle validation. */
export type OrderTransitionInput = WholesaleTransitionInput;
export type OrderTransitionResult = WholesaleTransitionResult;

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

/** Required actor roles for each order tier's seller and buyer. */
const ORDER_PARTICIPANTS: Record<OrderType, { sellerRole: UserRole; buyerRole: UserRole }> = {
  WHOLESALE: { sellerRole: 'FARMER', buyerRole: 'DISTRIBUTOR' },
  RETAIL: { sellerRole: 'DISTRIBUTOR', buyerRole: 'CUSTOMER' },
};

/**
 * Validate an order status transition for the acting user.
 *
 * - WHOLESALE seller `FARMER`: PENDING->CONFIRMED, CONFIRMED->DELIVERED,
 *   PENDING->CANCELLED, CONFIRMED->CANCELLED
 * - WHOLESALE buyer `DISTRIBUTOR`: PENDING->CANCELLED, CONFIRMED->DELIVERED
 * - RETAIL seller `DISTRIBUTOR`: same seller transitions
 * - RETAIL buyer `CUSTOMER`: same buyer transitions
 *
 * Terminal states (DELIVERED/CANCELLED) and same-state requests are rejected so
 * stock restoration and child batch spawning can never run twice. Only wholesale
 * delivery spawns traced child batches; retail delivery just closes the sale.
 */
export function resolveOrderStatusTransition(input: OrderTransitionInput): OrderTransitionResult {
  const participants = ORDER_PARTICIPANTS[input.order.orderType];
  if (!participants) {
    throw new OrderTransitionError(
      'ORDER_TYPE_NOT_SUPPORTED',
      `Orders of type ${input.order.orderType} do not support status transitions`,
    );
  }

  const isSeller =
    input.actorRole === participants.sellerRole && input.actorId === input.order.sellerId;
  const isBuyer =
    input.actorRole === participants.buyerRole && input.actorId === input.order.buyerId;

  if (!isSeller && !isBuyer) {
    throw new OrderTransitionError(
      'ACTOR_NOT_ALLOWED',
      `Only the ${participants.sellerRole} seller or ${participants.buyerRole} buyer may update this order status`,
    );
  }

  const allowed = isSeller
    ? SELLER_TRANSITIONS[input.order.status]
    : BUYER_TRANSITIONS[input.order.status];

  if (!allowed.includes(input.targetStatus)) {
    throw new OrderTransitionError(
      'INVALID_TRANSITION',
      `Cannot transition order from ${input.order.status} to ${input.targetStatus}`,
    );
  }

  const sideEffect: OrderTransitionSideEffect =
    input.targetStatus === 'CANCELLED'
      ? 'RESTORE_STOCK'
      : input.targetStatus === 'DELIVERED' && input.order.orderType === 'WHOLESALE'
        ? 'SPAWN_CHILD_BATCHES'
        : 'NONE';

  return { nextStatus: input.targetStatus, sideEffect };
}

/**
 * Validate a wholesale-only order status transition. Kept for wholesale callers
 * and tests; retail transitions go through `resolveOrderStatusTransition`.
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

  return resolveOrderStatusTransition(input);
}

export interface ChildBatchSource {
  id: string;
  productId: string;
  unit: string;
  harvestedAt: Date;
  expiresAt: Date;
  storageNeeds: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null;
  actualStorage: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null;
  pickupWindowStart: Date | null;
  pickupWindowEnd: Date | null;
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
 * quantity and purchase price change. Storage and pickup fields are also copied.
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
    storageNeeds: sourceBatch.storageNeeds,
    actualStorage: sourceBatch.actualStorage,
    pickupWindowStart: sourceBatch.pickupWindowStart,
    pickupWindowEnd: sourceBatch.pickupWindowEnd,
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
  transitAssessment?: TransitAssessment;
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
export function toOrderItemResponse(
  item: OrderItem,
  transitAssessment?: TransitAssessment,
): OrderItemResponse {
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
    transitAssessment,
  };
}

/** Map a persisted order plus its items to the raw JSON API shape. */
export function toOrderResponse(
  order: Order,
  items: readonly OrderItem[],
  options?: { transitAssessment?: TransitAssessment[] },
): OrderResponse {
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
    items: items.map((item, i) => toOrderItemResponse(item, options?.transitAssessment?.[i])),
  };
}

export interface BuildOrderStatusEventInput {
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorId: string;
  actorRole: UserRole;
  note?: string | null;
  createdAt?: Date;
}

/** Build an append-only order status timeline row for creation or transition. */
export function buildOrderStatusEvent(input: BuildOrderStatusEventInput): NewOrderStatusEvent {
  return {
    orderId: input.orderId,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actorId: input.actorId,
    actorRole: input.actorRole,
    note: input.note ?? null,
    createdAt: input.createdAt ?? new Date(),
  };
}

/** Raw JSON timeline event returned by `GET /api/v1/orders/:id/tracking`. */
export interface OrderTrackingEventResponse {
  id: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorId: string;
  actorRole: UserRole;
  note: string | null;
  createdAt: Date;
}

/** Raw JSON order tracking payload (no `{ data }` envelope). */
export interface OrderTrackingResponse {
  orderId: string;
  orderType: OrderType;
  status: OrderStatus;
  deliveryLga: string;
  estimatedTransitHours: number;
  events: OrderTrackingEventResponse[];
}

/**
 * Map an order and its append-only status events to the tracking API shape.
 * Events are returned in chronological (oldest-first) order.
 */
export function toOrderTrackingResponse(
  order: Pick<Order, 'id' | 'orderType' | 'status' | 'deliveryLga'>,
  events: readonly OrderStatusEvent[],
  estimatedTransitHours: number,
): OrderTrackingResponse {
  const chronological = [...events].sort(
    (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
  );

  return {
    orderId: order.id,
    orderType: order.orderType,
    status: order.status,
    deliveryLga: order.deliveryLga,
    estimatedTransitHours,
    events: chronological.map((event) => ({
      id: event.id,
      orderId: event.orderId,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus,
      actorId: event.actorId,
      actorRole: event.actorRole,
      note: event.note ?? null,
      createdAt: event.createdAt,
    })),
  };
}

/**
 * Group order item rows by their parent order id so a role-scoped order list can
 * be assembled with one extra query instead of one query per order.
 */
export function groupOrderItemsByOrderId(items: readonly OrderItem[]): Map<string, OrderItem[]> {
  const grouped = new Map<string, OrderItem[]>();
  for (const item of items) {
    const existing = grouped.get(item.orderId);
    if (existing) {
      existing.push(item);
    } else {
      grouped.set(item.orderId, [item]);
    }
  }
  return grouped;
}
