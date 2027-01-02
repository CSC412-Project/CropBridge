import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user, userRoleEnum } from './auth';
import { batches } from './batches';

export const orderTypeEnum = pgEnum('order_type', ['WHOLESALE', 'RETAIL']);
export const orderStatusEnum = pgEnum('order_status', [
  'PENDING',
  'CONFIRMED',
  'DELIVERED',
  'CANCELLED',
]);
export const paymentMethodEnum = pgEnum('payment_method', ['PAY_ON_DELIVERY', 'MOCK_PAID']);

/** Two-tier orders: farmer -> distributor (WHOLESALE) or distributor -> customer (RETAIL). */
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderType: orderTypeEnum('order_type').notNull(),
    buyerId: text('buyer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    sellerId: text('seller_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    status: orderStatusEnum('status').notNull().default('PENDING'),
    paymentMethod: paymentMethodEnum('payment_method'),
    currency: text('currency').notNull().default('NGN'),
    totalAmountKobo: integer('total_amount_kobo').notNull(),
    deliveryLga: text('delivery_lga').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('orders_total_amount_kobo_non_negative', sql`${table.totalAmountKobo} >= 0`),
    check('orders_currency_ngn', sql`${table.currency} = 'NGN'`),
    index('orders_buyer_id_idx').on(table.buyerId),
    index('orders_seller_id_idx').on(table.sellerId),
    index('orders_status_idx').on(table.status),
    index('orders_buyer_seller_status_type_created_idx').on(
      table.buyerId,
      table.sellerId,
      table.status,
      table.orderType,
      table.createdAt,
    ),
  ],
);

/** Line items snapshotting price and auto-markdown discount at purchase time. */
export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPriceAtPurchaseKobo: integer('unit_price_at_purchase_kobo').notNull(),
    discountPercentApplied: integer('discount_percent_applied').notNull().default(0),
  },
  (table) => [
    check('order_items_quantity_positive', sql`${table.quantity} > 0`),
    check(
      'order_items_unit_price_at_purchase_kobo_non_negative',
      sql`${table.unitPriceAtPurchaseKobo} >= 0`,
    ),
    check(
      'order_items_discount_percent_applied_range',
      sql`${table.discountPercentApplied} >= 0 AND ${table.discountPercentApplied} <= 100`,
    ),
    index('order_items_order_id_idx').on(table.orderId),
    index('order_items_batch_id_idx').on(table.batchId),
  ],
);

/** Append-only lifecycle timeline for an order (creation and every transition). */
export const orderStatusEvents = pgTable(
  'order_status_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: orderStatusEnum('from_status'),
    toStatus: orderStatusEnum('to_status').notNull(),
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    actorRole: userRoleEnum('actor_role').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('order_status_events_order_created_idx').on(table.orderId, table.createdAt),
    index('order_status_events_actor_id_idx').on(table.actorId),
  ],
);

export type OrderType = (typeof orderTypeEnum.enumValues)[number];
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number];
export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type OrderItem = typeof orderItems.$inferSelect;
export type NewOrderItem = typeof orderItems.$inferInsert;
export type OrderStatusEvent = typeof orderStatusEvents.$inferSelect;
export type NewOrderStatusEvent = typeof orderStatusEvents.$inferInsert;
