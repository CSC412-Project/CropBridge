import { describe, expect, test } from 'bun:test';
import type { Order, OrderItem } from '../src/db/schema';
import {
  OrderQuoteError,
  quoteWholesaleOrder,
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
