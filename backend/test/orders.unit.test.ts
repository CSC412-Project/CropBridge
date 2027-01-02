import { describe, expect, test } from 'bun:test';
import type { Order, OrderItem } from '../src/db/schema';
import { MAX_POSTGRES_INTEGER } from '../src/common/currency';
import {
  buildWholesaleChildBatch,
  OrderQuoteError,
  OrderTransitionError,
  quoteRetailOrder,
  quoteWholesaleOrder,
  resolveOrderStatusTransition,
  resolveWholesaleStatusTransition,
  toOrderItemResponse,
  toOrderResponse,
  type WholesaleQuoteBatch,
} from '../src/orders/orders.util';

const NOW = new Date('2026-12-21T00:00:00.000Z');
const SELLER_ID = 'seed-user-farmer-uyo';
const OTHER_SELLER_ID = 'seed-user-farmer-ikot-ekpene';

const HOUR = 3_600_000;

function makeBatch(overrides: Partial<WholesaleQuoteBatch> = {}): WholesaleQuoteBatch {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    ownerId: SELLER_ID,
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    expiresAt: new Date(NOW.getTime() + 72 * HOUR),
    ...overrides,
  };
}

function captureQuoteError(fn: () => unknown): OrderQuoteError {
  try {
    fn();
  } catch (error) {
    if (error instanceof OrderQuoteError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected an OrderQuoteError');
}

describe('quoteWholesaleOrder', () => {
  test('prices fresh and near-expiry batches with the 20% markdown', () => {
    const fresh = makeBatch();
    const expiring = makeBatch({
      id: '20000000-0000-4000-8000-000000000002',
      unitPriceKobo: 100_000,
      quantityAvailable: 4,
      expiresAt: new Date(NOW.getTime() + 12 * HOUR),
    });

    const quote = quoteWholesaleOrder(
      SELLER_ID,
      [
        { batchId: fresh.id, quantity: 2 },
        { batchId: expiring.id, quantity: 3 },
      ],
      [fresh, expiring],
      { now: NOW },
    );

    expect(quote.lines).toHaveLength(2);
    expect(quote.lines[0]).toMatchObject({
      batchId: fresh.id,
      quantity: 2,
      unitPriceAtPurchaseKobo: 250_000,
      discountPercentApplied: 0,
      lineTotalKobo: 500_000,
      freshnessStatus: 'FRESH',
    });
    expect(quote.lines[1]).toMatchObject({
      batchId: expiring.id,
      quantity: 3,
      unitPriceAtPurchaseKobo: 80_000,
      discountPercentApplied: 20,
      lineTotalKobo: 240_000,
      freshnessStatus: 'EXPIRING_SOON',
    });
    expect(quote.totalAmountKobo).toBe(740_000);
  });

  test('accepts the full available quantity', () => {
    const batch = makeBatch({ quantityAvailable: 7 });
    const quote = quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 7 }], [batch], {
      now: NOW,
    });
    expect(quote.lines[0].quantity).toBe(7);
  });

  test('rejects order line totals above the PostgreSQL integer limit', () => {
    const batch = makeBatch({ unitPriceKobo: MAX_POSTGRES_INTEGER, quantityAvailable: 2 });
    expect(() =>
      quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 2 }], [batch], { now: NOW }),
    ).toThrow('Order line total exceeds the supported maximum');
  });

  test('rejects accumulated totals above the PostgreSQL integer limit', () => {
    const first = makeBatch({
      unitPriceKobo: Math.floor(MAX_POSTGRES_INTEGER / 2) + 1,
      quantityAvailable: 1,
    });
    const second = makeBatch({
      id: '20000000-0000-4000-8000-000000000004',
      unitPriceKobo: Math.floor(MAX_POSTGRES_INTEGER / 2) + 1,
      quantityAvailable: 1,
    });
    expect(() =>
      quoteWholesaleOrder(
        SELLER_ID,
        [
          { batchId: first.id, quantity: 1 },
          { batchId: second.id, quantity: 1 },
        ],
        [first, second],
        { now: NOW },
      ),
    ).toThrow('Order total exceeds the supported maximum');
  });

  test('supports zero-price items when the configured discount is 100%', () => {
    const batch = makeBatch({ expiresAt: new Date(NOW.getTime() + HOUR) });
    const quote = quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 1 }], [batch], {
      now: NOW,
      thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 100 },
    });
    expect(quote.lines[0].unitPriceAtPurchaseKobo).toBe(0);
    expect(quote.totalAmountKobo).toBe(0);
  });

  test('rejects expired batches with EXPIRED', () => {
    const batch = makeBatch({ expiresAt: new Date(NOW.getTime() - 5 * HOUR) });
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 1 }], [batch], { now: NOW }),
    );
    expect(error.code).toBe('EXPIRED');
    expect(error.message).toContain('has expired');
  });

  test('rejects quantities above available stock with INSUFFICIENT_STOCK', () => {
    const batch = makeBatch({ quantityAvailable: 2 });
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 3 }], [batch], { now: NOW }),
    );
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.message).toContain('requested 3, available 2');
  });

  test('rejects zero-stock batches with INSUFFICIENT_STOCK', () => {
    const batch = makeBatch({ quantityAvailable: 0 });
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 1 }], [batch], { now: NOW }),
    );
    expect(error.code).toBe('INSUFFICIENT_STOCK');
  });

  test('rejects batches owned by a different seller with MIXED_SELLER', () => {
    const ownBatch = makeBatch();
    const otherBatch = makeBatch({
      id: '20000000-0000-4000-8000-000000000003',
      ownerId: OTHER_SELLER_ID,
    });
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(
        SELLER_ID,
        [
          { batchId: ownBatch.id, quantity: 1 },
          { batchId: otherBatch.id, quantity: 1 },
        ],
        [ownBatch, otherBatch],
        { now: NOW },
      ),
    );
    expect(error.code).toBe('MIXED_SELLER');
    expect(error.message).toBe('All items must belong to the same FARMER seller');
  });

  test('rejects missing batches with BATCH_NOT_FOUND', () => {
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(
        SELLER_ID,
        [{ batchId: '20000000-0000-4000-8000-000000000999', quantity: 1 }],
        [makeBatch()],
        { now: NOW },
      ),
    );
    expect(error.code).toBe('BATCH_NOT_FOUND');
  });

  test('rejects duplicate batch ids with INVALID_ORDER', () => {
    const batch = makeBatch();
    const error = captureQuoteError(() =>
      quoteWholesaleOrder(
        SELLER_ID,
        [
          { batchId: batch.id, quantity: 1 },
          { batchId: batch.id, quantity: 2 },
        ],
        [batch],
        { now: NOW },
      ),
    );
    expect(error.code).toBe('INVALID_ORDER');
    expect(error.message).toContain('only once');
  });

  test('rejects empty item lists and non-positive quantities with INVALID_ORDER', () => {
    const emptyError = captureQuoteError(() =>
      quoteWholesaleOrder(SELLER_ID, [], [], { now: NOW }),
    );
    expect(emptyError.code).toBe('INVALID_ORDER');

    const batch = makeBatch();
    const quantityError = captureQuoteError(() =>
      quoteWholesaleOrder(SELLER_ID, [{ batchId: batch.id, quantity: 0 }], [batch], { now: NOW }),
    );
    expect(quantityError.code).toBe('INVALID_ORDER');
  });

  test('honours injectable freshness thresholds', () => {
    const batch = makeBatch({
      unitPriceKobo: 100_000,
      expiresAt: new Date(NOW.getTime() + 30 * HOUR),
    });

    const defaultQuote = quoteWholesaleOrder(
      SELLER_ID,
      [{ batchId: batch.id, quantity: 1 }],
      [batch],
      { now: NOW },
    );
    expect(defaultQuote.lines[0].discountPercentApplied).toBe(20);

    const strictQuote = quoteWholesaleOrder(
      SELLER_ID,
      [{ batchId: batch.id, quantity: 1 }],
      [batch],
      { now: NOW, thresholds: { expiringSoonHours: 24, expiringDiscountPercent: 10 } },
    );
    expect(strictQuote.lines[0].discountPercentApplied).toBe(0);
    expect(strictQuote.lines[0].unitPriceAtPurchaseKobo).toBe(100_000);
  });
});

describe('quoteRetailOrder', () => {
  const DISTRIBUTOR_ID = 'seed-user-distributor-eket';

  test('prices distributor stock with the compute-on-read markdown', () => {
    const fresh = makeBatch({
      ownerId: DISTRIBUTOR_ID,
      quantityAvailable: 5,
      unitPriceKobo: 150_000,
      expiresAt: new Date(NOW.getTime() + 72 * HOUR),
    });
    const expiring = makeBatch({
      id: '20000000-0000-4000-8000-000000000004',
      ownerId: DISTRIBUTOR_ID,
      quantityAvailable: 3,
      unitPriceKobo: 100_000,
      expiresAt: new Date(NOW.getTime() + 12 * HOUR),
    });

    const quote = quoteRetailOrder(
      DISTRIBUTOR_ID,
      [
        { batchId: fresh.id, quantity: 2 },
        { batchId: expiring.id, quantity: 1 },
      ],
      [fresh, expiring],
      { now: NOW },
    );

    expect(quote.lines[0]).toMatchObject({
      unitPriceAtPurchaseKobo: 150_000,
      discountPercentApplied: 0,
      freshnessStatus: 'FRESH',
    });
    expect(quote.lines[1]).toMatchObject({
      unitPriceAtPurchaseKobo: 80_000,
      discountPercentApplied: 20,
      freshnessStatus: 'EXPIRING_SOON',
    });
    expect(quote.totalAmountKobo).toBe(380_000);
  });

  test('rejects farmer-direct batches with a DISTRIBUTOR seller message', () => {
    const farmerBatch = makeBatch({ ownerId: SELLER_ID });
    const error = captureQuoteError(() =>
      quoteRetailOrder(DISTRIBUTOR_ID, [{ batchId: farmerBatch.id, quantity: 1 }], [farmerBatch], {
        now: NOW,
      }),
    );
    expect(error.code).toBe('MIXED_SELLER');
    expect(error.message).toBe('All items must belong to the same DISTRIBUTOR seller');
  });

  test('rejects expired, sold-out and missing batches', () => {
    const expired = makeBatch({
      ownerId: DISTRIBUTOR_ID,
      expiresAt: new Date(NOW.getTime() - HOUR),
    });
    expect(
      captureQuoteError(() =>
        quoteRetailOrder(DISTRIBUTOR_ID, [{ batchId: expired.id, quantity: 1 }], [expired], {
          now: NOW,
        }),
      ).code,
    ).toBe('EXPIRED');

    const soldOut = makeBatch({ ownerId: DISTRIBUTOR_ID, quantityAvailable: 0 });
    expect(
      captureQuoteError(() =>
        quoteRetailOrder(DISTRIBUTOR_ID, [{ batchId: soldOut.id, quantity: 1 }], [soldOut], {
          now: NOW,
        }),
      ).code,
    ).toBe('INSUFFICIENT_STOCK');

    expect(
      captureQuoteError(() =>
        quoteRetailOrder(
          DISTRIBUTOR_ID,
          [{ batchId: '20000000-0000-4000-8000-000000000999', quantity: 1 }],
          [],
          { now: NOW },
        ),
      ).code,
    ).toBe('BATCH_NOT_FOUND');
  });
});

describe('resolveWholesaleStatusTransition', () => {
  const BUYER_ID = 'seed-user-distributor-eket';
  const baseOrder = {
    orderType: 'WHOLESALE' as const,
    buyerId: BUYER_ID,
    sellerId: SELLER_ID,
  };

  function resolve(
    status: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
    actorId: string,
    actorRole: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER',
    targetStatus: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
  ) {
    return resolveWholesaleStatusTransition({
      order: { ...baseOrder, status },
      actorId,
      actorRole,
      targetStatus,
    });
  }

  function captureTransitionError(fn: () => unknown): OrderTransitionError {
    try {
      fn();
    } catch (error) {
      if (error instanceof OrderTransitionError) {
        return error;
      }
      throw error;
    }
    throw new Error('Expected an OrderTransitionError');
  }

  test('seller can confirm, deliver and cancel allowed states', () => {
    expect(resolve('PENDING', SELLER_ID, 'FARMER', 'CONFIRMED')).toEqual({
      nextStatus: 'CONFIRMED',
      sideEffect: 'NONE',
    });
    expect(resolve('CONFIRMED', SELLER_ID, 'FARMER', 'DELIVERED')).toEqual({
      nextStatus: 'DELIVERED',
      sideEffect: 'SPAWN_CHILD_BATCHES',
    });
    expect(resolve('PENDING', SELLER_ID, 'FARMER', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
    expect(resolve('CONFIRMED', SELLER_ID, 'FARMER', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
  });

  test('buyer can cancel pending and confirm delivery of confirmed orders only', () => {
    expect(resolve('PENDING', BUYER_ID, 'DISTRIBUTOR', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
    expect(resolve('CONFIRMED', BUYER_ID, 'DISTRIBUTOR', 'DELIVERED')).toEqual({
      nextStatus: 'DELIVERED',
      sideEffect: 'SPAWN_CHILD_BATCHES',
    });

    expect(
      captureTransitionError(() => resolve('PENDING', BUYER_ID, 'DISTRIBUTOR', 'CONFIRMED')).code,
    ).toBe('INVALID_TRANSITION');
    expect(
      captureTransitionError(() => resolve('CONFIRMED', BUYER_ID, 'DISTRIBUTOR', 'CANCELLED')).code,
    ).toBe('INVALID_TRANSITION');
  });

  test('rejects skipping states, re-delivering, re-cancelling and same-state requests', () => {
    const cases: Array<
      [
        'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
        'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
      ]
    > = [
      ['PENDING', 'DELIVERED'],
      ['PENDING', 'PENDING'],
      ['CONFIRMED', 'CONFIRMED'],
      ['DELIVERED', 'CANCELLED'],
      ['DELIVERED', 'DELIVERED'],
      ['CANCELLED', 'CANCELLED'],
      ['CANCELLED', 'CONFIRMED'],
      ['CANCELLED', 'DELIVERED'],
    ];

    for (const [status, targetStatus] of cases) {
      const error = captureTransitionError(() =>
        resolve(status, SELLER_ID, 'FARMER', targetStatus),
      );
      expect(error.code).toBe('INVALID_TRANSITION');
      expect(error.message).toContain('Cannot transition');
    }
  });

  test('rejects unrelated users, wrong roles and customers', () => {
    expect(
      captureTransitionError(() => resolve('PENDING', OTHER_SELLER_ID, 'FARMER', 'CONFIRMED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');

    expect(
      captureTransitionError(() => resolve('PENDING', SELLER_ID, 'DISTRIBUTOR', 'CONFIRMED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');

    expect(
      captureTransitionError(() => resolve('PENDING', BUYER_ID, 'FARMER', 'CANCELLED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');

    expect(
      captureTransitionError(() => resolve('PENDING', 'customer-1', 'CUSTOMER', 'CANCELLED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');
  });

  test('rejects non-wholesale orders', () => {
    const error = captureTransitionError(() =>
      resolveWholesaleStatusTransition({
        order: { ...baseOrder, orderType: 'RETAIL', status: 'PENDING' },
        actorId: SELLER_ID,
        actorRole: 'FARMER',
        targetStatus: 'CONFIRMED',
      }),
    );
    expect(error.code).toBe('ORDER_NOT_WHOLESALE');
  });
});

describe('resolveOrderStatusTransition for RETAIL orders', () => {
  const BUYER_ID = 'seed-user-customer-abak';
  const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
  const baseOrder = {
    orderType: 'RETAIL' as const,
    buyerId: BUYER_ID,
    sellerId: DISTRIBUTOR_ID,
  };

  function resolve(
    status: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
    actorId: string,
    actorRole: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER',
    targetStatus: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED',
  ) {
    return resolveOrderStatusTransition({
      order: { ...baseOrder, status },
      actorId,
      actorRole,
      targetStatus,
    });
  }

  function captureTransitionError(fn: () => unknown): OrderTransitionError {
    try {
      fn();
    } catch (error) {
      if (error instanceof OrderTransitionError) {
        return error;
      }
      throw error;
    }
    throw new Error('Expected an OrderTransitionError');
  }

  test('distributor seller confirms, delivers and cancels retail orders', () => {
    expect(resolve('PENDING', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'CONFIRMED')).toEqual({
      nextStatus: 'CONFIRMED',
      sideEffect: 'NONE',
    });
    expect(resolve('CONFIRMED', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'DELIVERED')).toEqual({
      nextStatus: 'DELIVERED',
      sideEffect: 'NONE',
    });
    expect(resolve('PENDING', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
    expect(resolve('CONFIRMED', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
  });

  test('customer buyer can only cancel pending or confirm delivery of confirmed retail orders', () => {
    expect(resolve('PENDING', BUYER_ID, 'CUSTOMER', 'CANCELLED')).toEqual({
      nextStatus: 'CANCELLED',
      sideEffect: 'RESTORE_STOCK',
    });
    expect(resolve('CONFIRMED', BUYER_ID, 'CUSTOMER', 'DELIVERED')).toEqual({
      nextStatus: 'DELIVERED',
      sideEffect: 'NONE',
    });

    for (const [status, targetStatus] of [
      ['PENDING', 'CONFIRMED'],
      ['PENDING', 'DELIVERED'],
      ['CONFIRMED', 'CANCELLED'],
      ['DELIVERED', 'CANCELLED'],
      ['CANCELLED', 'CANCELLED'],
    ] as const) {
      expect(
        captureTransitionError(() => resolve(status, BUYER_ID, 'CUSTOMER', targetStatus)).code,
      ).toBe('INVALID_TRANSITION');
    }
  });

  test('rejects farmers, distributors as buyers, unrelated customers and wrong buyers', () => {
    expect(
      captureTransitionError(() => resolve('PENDING', SELLER_ID, 'FARMER', 'CONFIRMED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');
    expect(
      captureTransitionError(() => resolve('PENDING', BUYER_ID, 'DISTRIBUTOR', 'CANCELLED')).code,
    ).toBe('ACTOR_NOT_ALLOWED');
    expect(
      captureTransitionError(() => resolve('PENDING', OTHER_SELLER_ID, 'DISTRIBUTOR', 'CONFIRMED'))
        .code,
    ).toBe('ACTOR_NOT_ALLOWED');
    expect(
      captureTransitionError(() => resolve('PENDING', 'other-customer', 'CUSTOMER', 'CANCELLED'))
        .code,
    ).toBe('ACTOR_NOT_ALLOWED');
  });

  test('retail delivery has no side effect while cancellation restores stock once', () => {
    const delivered = resolve('CONFIRMED', BUYER_ID, 'CUSTOMER', 'DELIVERED');
    expect(delivered.sideEffect).toBe('NONE');

    const cancelled = resolve('PENDING', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'CANCELLED');
    expect(cancelled.sideEffect).toBe('RESTORE_STOCK');

    expect(
      captureTransitionError(() => resolve('CANCELLED', DISTRIBUTOR_ID, 'DISTRIBUTOR', 'CANCELLED'))
        .code,
    ).toBe('INVALID_TRANSITION');
  });
});

describe('buildWholesaleChildBatch', () => {
  const HARVESTED_AT = new Date('2026-12-19T08:00:00.000Z');
  const EXPIRES_AT = new Date('2026-12-23T08:00:00.000Z');

  test('copies farmer timestamps and source id verbatim without resetting shelf life', () => {
    const source = {
      id: '20000000-0000-4000-8000-000000000001',
      productId: '10000000-0000-4000-8000-000000000001',
      unit: 'bundle',
      harvestedAt: HARVESTED_AT,
      expiresAt: EXPIRES_AT,
    };
    const child = buildWholesaleChildBatch(
      {
        batchId: source.id,
        quantity: 4,
        unitPriceAtPurchaseKobo: 180_000,
      },
      source,
      { id: 'seed-user-distributor-eket', lga: 'Eket' },
      NOW,
    );

    expect(child.productId).toBe(source.productId);
    expect(child.ownerId).toBe('seed-user-distributor-eket');
    expect(child.sourceBatchId).toBe(source.id);
    expect(child.lga).toBe('Eket');
    expect(child.unit).toBe('bundle');
    expect(child.quantityAvailable).toBe(4);
    expect(child.unitPriceKobo).toBe(180_000);
    expect(child.harvestedAt).toEqual(HARVESTED_AT);
    expect(child.expiresAt).toEqual(EXPIRES_AT);
    expect(child.harvestedAt).not.toBe(HARVESTED_AT);
    expect(child.expiresAt).not.toBe(EXPIRES_AT);
    expect(child.createdAt).toBe(NOW);
    expect(child.updatedAt).toBe(NOW);
    expect(source.harvestedAt).toBe(HARVESTED_AT);
  });
});

describe('order response mapping', () => {
  const order: Order = {
    id: '30000000-0000-4000-8000-000000000001',
    orderType: 'WHOLESALE',
    buyerId: 'seed-user-distributor-eket',
    sellerId: SELLER_ID,
    status: 'PENDING',
    paymentMethod: null,
    currency: 'NGN',
    totalAmountKobo: 740_000,
    deliveryLga: 'Eket',
    createdAt: NOW,
    updatedAt: NOW,
  };

  const items: OrderItem[] = [
    {
      id: '40000000-0000-4000-8000-000000000001',
      orderId: order.id,
      batchId: '20000000-0000-4000-8000-000000000001',
      quantity: 2,
      unitPriceAtPurchaseKobo: 250_000,
      discountPercentApplied: 0,
    },
    {
      id: '40000000-0000-4000-8000-000000000002',
      orderId: order.id,
      batchId: '20000000-0000-4000-8000-000000000002',
      quantity: 3,
      unitPriceAtPurchaseKobo: 80_000,
      discountPercentApplied: 20,
    },
  ];

  test('maps kobo amounts to NGN without a response envelope', () => {
    const response = toOrderResponse(order, items);
    expect(response.totalAmountKobo).toBe(740_000);
    expect(response.totalAmount).toBe(7400);
    expect(response.currency).toBe('NGN');
    expect(response.paymentMethod).toBeNull();
    expect(response.items).toHaveLength(2);
    expect(response).not.toHaveProperty('data');
  });

  test('computes line totals in kobo and NGN', () => {
    const response = toOrderItemResponse(items[1]);
    expect(response.unitPriceAtPurchase).toBe(800);
    expect(response.lineTotalKobo).toBe(240_000);
    expect(response.lineTotal).toBe(2400);
    expect(response.discountPercentApplied).toBe(20);
  });
});
