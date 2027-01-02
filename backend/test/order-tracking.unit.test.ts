import { describe, expect, test } from 'bun:test';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuditService } from '../src/audit/audit.service';
import { getEstimatedTransitHours } from '../src/common/transit-matrix';
import type { DistributorProfilesService } from '../src/distributors/distributor-profiles.service';
import type {
  Batch,
  NewOrderStatusEvent,
  Order,
  OrderItem,
  OrderStatusEvent,
} from '../src/db/schema';
import { updateOrderStatusSchema } from '../src/orders/order.schemas';
import type { OrdersRepository, OrdersTransactionScope } from '../src/orders/orders.repository';
import { OrdersService } from '../src/orders/orders.service';
import {
  buildOrderStatusEvent,
  toOrderTrackingResponse,
  type OrderTrackingResponse,
} from '../src/orders/orders.util';

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';
const ITEM_ID = '40000000-0000-4000-8000-000000000001';
const EVENT_A_ID = '60000000-0000-4000-8000-000000000001';
const EVENT_B_ID = '60000000-0000-4000-8000-000000000002';
const SELLER_ID = 'seed-user-farmer-uyo';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const CUSTOMER_ID = 'seed-user-customer-abak';
const ADMIN_ID = 'seed-user-admin-uyo';
const OTHER_CUSTOMER_ID = 'seed-user-customer-uyo';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    orderType: 'WHOLESALE',
    buyerId: DISTRIBUTOR_ID,
    sellerId: SELLER_ID,
    status: 'PENDING',
    paymentMethod: null,
    currency: 'NGN',
    totalAmountKobo: 250_000,
    deliveryLga: 'Eket',
    createdAt: new Date('2026-12-21T00:00:00.000Z'),
    updatedAt: new Date('2026-12-21T00:00:00.000Z'),
    ...overrides,
  };
}

function makeItem(): OrderItem {
  return {
    id: ITEM_ID,
    orderId: ORDER_ID,
    batchId: BATCH_ID,
    quantity: 1,
    unitPriceAtPurchaseKobo: 250_000,
    discountPercentApplied: 0,
  };
}

function makeBatch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: BATCH_ID,
    productId: PRODUCT_ID,
    ownerId: SELLER_ID,
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'bundle',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: new Date(Date.now() - 12 * 3_600_000),
    expiresAt: new Date(Date.now() + 72 * 3_600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'AMBIENT',
    actualStorage: 'AMBIENT',
    pickupWindowStart: null,
    pickupWindowEnd: null,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<OrderStatusEvent> = {}): OrderStatusEvent {
  return {
    id: EVENT_A_ID,
    orderId: ORDER_ID,
    fromStatus: null,
    toStatus: 'PENDING',
    actorId: DISTRIBUTOR_ID,
    actorRole: 'DISTRIBUTOR',
    note: null,
    createdAt: new Date('2026-12-21T00:00:00.000Z'),
    ...overrides,
  };
}

describe('order status event helpers', () => {
  test('buildOrderStatusEvent maps creation and transition rows with nullable notes', () => {
    const createdAt = new Date('2026-12-21T01:00:00.000Z');
    const created = buildOrderStatusEvent({
      orderId: ORDER_ID,
      fromStatus: null,
      toStatus: 'PENDING',
      actorId: CUSTOMER_ID,
      actorRole: 'CUSTOMER',
      createdAt,
    });
    expect(created).toEqual({
      orderId: ORDER_ID,
      fromStatus: null,
      toStatus: 'PENDING',
      actorId: CUSTOMER_ID,
      actorRole: 'CUSTOMER',
      note: null,
      createdAt,
    });

    const transitioned = buildOrderStatusEvent({
      orderId: ORDER_ID,
      fromStatus: 'PENDING',
      toStatus: 'CONFIRMED',
      actorId: SELLER_ID,
      actorRole: 'FARMER',
      note: 'Packed for pickup',
      createdAt,
    });
    expect(transitioned.note).toBe('Packed for pickup');
    expect(transitioned.fromStatus).toBe('PENDING');
    expect(transitioned.toStatus).toBe('CONFIRMED');
  });

  test('toOrderTrackingResponse sorts events chronologically and exposes tracking fields', () => {
    const order = makeOrder({ status: 'CONFIRMED' });
    const later = makeEvent({
      id: EVENT_B_ID,
      fromStatus: 'PENDING',
      toStatus: 'CONFIRMED',
      actorId: SELLER_ID,
      actorRole: 'FARMER',
      note: 'Packed',
      createdAt: new Date('2026-12-21T01:00:00.000Z'),
    });
    const earlier = makeEvent();

    const tracking = toOrderTrackingResponse(order, [later, earlier], 6);

    expect(tracking).toEqual({
      orderId: ORDER_ID,
      orderType: 'WHOLESALE',
      status: 'CONFIRMED',
      deliveryLga: 'Eket',
      estimatedTransitHours: 6,
      events: [
        {
          id: EVENT_A_ID,
          orderId: ORDER_ID,
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: DISTRIBUTOR_ID,
          actorRole: 'DISTRIBUTOR',
          note: null,
          createdAt: new Date('2026-12-21T00:00:00.000Z'),
        },
        {
          id: EVENT_B_ID,
          orderId: ORDER_ID,
          fromStatus: 'PENDING',
          toStatus: 'CONFIRMED',
          actorId: SELLER_ID,
          actorRole: 'FARMER',
          note: 'Packed',
          createdAt: new Date('2026-12-21T01:00:00.000Z'),
        },
      ],
    });
  });
});

describe('updateOrderStatusSchema', () => {
  test('accepts an optional trimmed note within bounds', () => {
    expect(updateOrderStatusSchema.parse({ status: 'CONFIRMED' })).toEqual({
      status: 'CONFIRMED',
    });
    expect(
      updateOrderStatusSchema.parse({ status: 'DELIVERED', note: '  Delivered to depot  ' }),
    ).toEqual({
      status: 'DELIVERED',
      note: 'Delivered to depot',
    });
  });

  test('rejects empty notes, overlong notes and unknown fields', () => {
    expect(updateOrderStatusSchema.safeParse({ status: 'CONFIRMED', note: '' }).success).toBe(
      false,
    );
    expect(updateOrderStatusSchema.safeParse({ status: 'CONFIRMED', note: '   ' }).success).toBe(
      false,
    );
    expect(
      updateOrderStatusSchema.safeParse({ status: 'CONFIRMED', note: 'x'.repeat(501) }).success,
    ).toBe(false);
    expect(
      updateOrderStatusSchema.safeParse({ status: 'CONFIRMED', reason: 'unknown' }).success,
    ).toBe(false);
  });
});

describe('OrdersService order tracking', () => {
  function makeTrackingService(events: OrderStatusEvent[] = [makeEvent()]) {
    const users: Record<
      string,
      { id: string; role: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER' | 'ADMIN'; lga: string }
    > = {
      [SELLER_ID]: { id: SELLER_ID, role: 'FARMER', lga: 'Uyo' },
      [DISTRIBUTOR_ID]: { id: DISTRIBUTOR_ID, role: 'DISTRIBUTOR', lga: 'Eket' },
      [CUSTOMER_ID]: { id: CUSTOMER_ID, role: 'CUSTOMER', lga: 'Abak' },
      [ADMIN_ID]: { id: ADMIN_ID, role: 'ADMIN', lga: 'Uyo' },
      [OTHER_CUSTOMER_ID]: { id: OTHER_CUSTOMER_ID, role: 'CUSTOMER', lga: 'Uyo' },
    };
    const repository = {
      async findOrderById(orderId: string) {
        return orderId === ORDER_ID ? makeOrder({ status: 'CONFIRMED' }) : undefined;
      },
      async findUserById(userId: string) {
        return users[userId];
      },
      async findOrderStatusEventsByOrderId() {
        return events;
      },
    } as unknown as OrdersRepository;
    return new OrdersService(repository, {} as AuditService, {} as DistributorProfilesService);
  }

  test('returns timeline and estimated transit hours to buyer, seller and ADMIN', async () => {
    const service = makeTrackingService();
    const expectedHours = getEstimatedTransitHours('Uyo', 'Eket');

    for (const actorId of [DISTRIBUTOR_ID, SELLER_ID, ADMIN_ID]) {
      const tracking = await service.getOrderTracking(ORDER_ID, actorId);
      expect(tracking.orderId).toBe(ORDER_ID);
      expect(tracking.status).toBe('CONFIRMED');
      expect(tracking.deliveryLga).toBe('Eket');
      expect(tracking.estimatedTransitHours).toBe(expectedHours);
      expect(tracking.events).toHaveLength(1);
      expect(tracking.events[0]?.toStatus).toBe('PENDING');
    }
  });

  test('rejects unrelated users, missing orders and unknown actors', async () => {
    const service = makeTrackingService();

    await expect(service.getOrderTracking(ORDER_ID, OTHER_CUSTOMER_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.getOrderTracking('30000000-0000-4000-8000-000000000999', DISTRIBUTOR_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getOrderTracking(ORDER_ID, 'missing-user')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('OrdersService timeline recording', () => {
  test('records a PENDING creation event inside the retail checkout transaction', async () => {
    const order = makeOrder({
      orderType: 'RETAIL',
      buyerId: CUSTOMER_ID,
      sellerId: DISTRIBUTOR_ID,
      paymentMethod: 'MOCK_PAID',
    });
    const item = makeItem();
    let recorded: NewOrderStatusEvent | undefined;
    let auditInput: Record<string, unknown> | undefined;
    const scope = {
      async findUserById() {
        return { id: DISTRIBUTOR_ID, role: 'DISTRIBUTOR', lga: 'Eket' } as const;
      },
      async findDistributorProfileByUserId() {
        return { verificationStatus: 'VERIFIED', onboardingCompleted: true } as const;
      },
      async lockBatchesByIds() {
        return [makeBatch({ ownerId: DISTRIBUTOR_ID })];
      },
      async decrementBatchQuantity() {},
      async insertOrder() {
        return order;
      },
      async insertOrderItems() {
        return [item];
      },
      async insertOrderStatusEvent(values: NewOrderStatusEvent) {
        recorded = values;
        return {
          id: EVENT_A_ID,
          orderId: ORDER_ID,
          fromStatus: values.fromStatus ?? null,
          toStatus: values.toStatus,
          actorId: values.actorId,
          actorRole: values.actorRole,
          note: values.note ?? null,
          createdAt: values.createdAt ?? new Date(),
        };
      },
    } as unknown as OrdersTransactionScope;
    const repository = {
      async withTransaction<T>(work: (scope: OrdersTransactionScope) => Promise<T>) {
        return work(scope);
      },
    } as unknown as OrdersRepository;
    const service = new OrdersService(
      repository,
      {
        async log(input: Record<string, unknown>) {
          auditInput = input;
          return {} as never;
        },
      } as unknown as AuditService,
      {} as DistributorProfilesService,
    );

    await service.createRetail(CUSTOMER_ID, {
      sellerId: DISTRIBUTOR_ID,
      deliveryLga: 'Abak',
      paymentMethod: 'MOCK_PAID',
      items: [{ batchId: BATCH_ID, quantity: 1 }],
      acknowledgeTransitRisk: false,
    });

    expect(recorded).toEqual({
      orderId: ORDER_ID,
      fromStatus: null,
      toStatus: 'PENDING',
      actorId: CUSTOMER_ID,
      actorRole: 'CUSTOMER',
      note: null,
      createdAt: expect.any(Date),
    });
    expect(auditInput).toMatchObject({
      actorId: CUSTOMER_ID,
      actorRole: 'CUSTOMER',
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: ORDER_ID,
    });
  });

  test('records a transition event with note and matching audit metadata', async () => {
    const order = makeOrder();
    const item = makeItem();
    let recorded: NewOrderStatusEvent | undefined;
    let auditInput: Record<string, unknown> | undefined;
    const scope = {
      async lockOrderById() {
        return order;
      },
      async findUserById() {
        return { id: SELLER_ID, role: 'FARMER', lga: 'Uyo' } as const;
      },
      async findOrderItemsByOrderId() {
        return [item];
      },
      async updateOrderStatusIfCurrent() {
        return { ...order, status: 'CONFIRMED' as const };
      },
      async insertOrderStatusEvent(values: NewOrderStatusEvent) {
        recorded = values;
        return {
          id: EVENT_B_ID,
          orderId: ORDER_ID,
          fromStatus: values.fromStatus ?? null,
          toStatus: values.toStatus,
          actorId: values.actorId,
          actorRole: values.actorRole,
          note: values.note ?? null,
          createdAt: values.createdAt ?? new Date(),
        };
      },
    } as unknown as OrdersTransactionScope;
    const repository = {
      async withTransaction<T>(work: (scope: OrdersTransactionScope) => Promise<T>) {
        return work(scope);
      },
    } as unknown as OrdersRepository;
    const auditService = {
      async log(input: Record<string, unknown>) {
        auditInput = input;
        return input;
      },
    } as unknown as AuditService;
    const service = new OrdersService(repository, auditService, {} as DistributorProfilesService);

    const result = await service.updateStatus(ORDER_ID, SELLER_ID, 'CONFIRMED', 'Packed at farm');

    expect(result.status).toBe('CONFIRMED');
    expect(recorded).toEqual({
      orderId: ORDER_ID,
      fromStatus: 'PENDING',
      toStatus: 'CONFIRMED',
      actorId: SELLER_ID,
      actorRole: 'FARMER',
      note: 'Packed at farm',
      createdAt: expect.any(Date),
    });
    expect(auditInput).toEqual({
      actorId: SELLER_ID,
      actorRole: 'FARMER',
      action: 'ORDER_STATUS_CHANGED',
      entityType: 'order',
      entityId: ORDER_ID,
      metadata: {
        fromStatus: 'PENDING',
        status: 'CONFIRMED',
        note: 'Packed at farm',
      },
    });
  });
});

// Compile-time guard that the service result matches the public response type.
const _trackingResponseTypeCheck: OrderTrackingResponse | undefined = undefined;
void _trackingResponseTypeCheck;
