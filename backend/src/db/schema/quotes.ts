import { index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth';
import { batches } from './batches';
import { products } from './products';
import { orders } from './orders';

export const quoteStatusEnum = pgEnum('quote_status', [
  'OPEN',
  'COUNTERED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
]);

/** RFQ quotes between farmers and distributors. */
export const quotes = pgTable(
  'quotes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    distributorId: text('distributor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    farmerId: text('farmer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    offeredUnitPriceKobo: integer('offered_unit_price_kobo').notNull(),
    counterUnitPriceKobo: integer('counter_unit_price_kobo'),
    status: quoteStatusEnum('status').notNull().default('OPEN'),
    message: text('message'),
    farmerNote: text('farmer_note'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('quotes_status_distributor_farmer_idx').on(
      table.status,
      table.distributorId,
      table.farmerId,
    ),
  ],
);

export type Quote = typeof quotes.$inferSelect;
export type NewQuote = typeof quotes.$inferInsert;
