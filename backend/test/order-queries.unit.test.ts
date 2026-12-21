import { describe, expect, test } from 'bun:test';
import type { OrderItem } from '../src/db/schema';
import { listOrdersQuerySchema } from '../src/orders/order.schemas';
import { groupOrderItemsByOrderId } from '../src/orders/orders.util';

const ORDER_A = '30000000-0000-4000-8000-000000000001';
const ORDER_B = '30000000-0000-4000-8000-000000000002';

function makeItem(id: string, orderId: string, batchId: string, quantity: number): OrderItem {
  return {
    id,
    orderId,
    batchId,
    quantity,
    unitPriceAtPurchaseKobo: 100_000,
    discountPercentApplied: 0,
  };
}

describe('groupOrderItemsByOrderId', () => {
  test('groups items by parent order while preserving item order', () => {
    const items = [
      makeItem('40000000-0000-4000-8000-000000000001', ORDER_A, 'batch-1', 1),
      makeItem('40000000-0000-4000-8000-000000000002', ORDER_B, 'batch-2', 2),
      makeItem('40000000-0000-4000-8000-000000000003', ORDER_A, 'batch-3', 3),
    ];

    const grouped = groupOrderItemsByOrderId(items);

    expect(grouped.get(ORDER_A)?.map((item) => item.id)).toEqual([
      '40000000-0000-4000-8000-000000000001',
      '40000000-0000-4000-8000-000000000003',
    ]);
    expect(grouped.get(ORDER_B)?.map((item) => item.id)).toEqual([
      '40000000-0000-4000-8000-000000000002',
    ]);
    expect(grouped.size).toBe(2);
  });

  test('returns an empty map for no items', () => {
    expect(groupOrderItemsByOrderId([]).size).toBe(0);
  });
});

describe('listOrdersQuerySchema', () => {
  test('accepts optional orderType and status filters', () => {
    expect(listOrdersQuerySchema.parse({})).toEqual({});
    expect(listOrdersQuerySchema.parse({ orderType: 'WHOLESALE', status: 'PENDING' })).toEqual({
      orderType: 'WHOLESALE',
      status: 'PENDING',
    });
    expect(listOrdersQuerySchema.parse({ orderType: 'RETAIL' })).toEqual({ orderType: 'RETAIL' });
  });

  test('rejects unknown orderType or status values', () => {
    expect(listOrdersQuerySchema.safeParse({ orderType: 'FARM_DIRECT' }).success).toBe(false);
    expect(listOrdersQuerySchema.safeParse({ status: 'REFUNDED' }).success).toBe(false);
    expect(listOrdersQuerySchema.safeParse({ orderType: '' }).success).toBe(false);
  });
});
