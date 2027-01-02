import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { products } from './products';

/**
 * Perishable stock lots. Child batches spawned on wholesale delivery keep the
 * farmer's original harvested_at/expires_at so shelf life is never reset.
 */
export const batches = pgTable(
  'batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    sourceBatchId: uuid('source_batch_id').references((): AnyPgColumn => batches.id, {
      onDelete: 'set null',
    }),
    lga: text('lga').notNull(),
    unit: text('unit').notNull(),
    quantityAvailable: integer('quantity_available').notNull(),
    unitPriceKobo: integer('unit_price_kobo').notNull(),
    harvestedAt: timestamp('harvested_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    isFlagged: boolean('is_flagged').default(false),
    flagReason: text('flag_reason'),
    storageNeeds: text('storage_needs').default('AMBIENT'),
    actualStorage: text('actual_storage'),
    pickupWindowStart: timestamp('pickup_window_start', { withTimezone: true }),
    pickupWindowEnd: timestamp('pickup_window_end', { withTimezone: true }),
  },
  (table) => [
    check('batches_quantity_available_non_negative', sql`${table.quantityAvailable} >= 0`),
    check('batches_unit_price_kobo_positive', sql`${table.unitPriceKobo} > 0`),
    check('batches_expires_after_harvested', sql`${table.expiresAt} > ${table.harvestedAt}`),
    index('batches_product_id_idx').on(table.productId),
    index('batches_owner_id_idx').on(table.ownerId),
    index('batches_source_batch_id_idx').on(table.sourceBatchId),
    index('batches_expires_at_idx').on(table.expiresAt),
    index('batches_expires_lga_product_owner_idx').on(
      table.expiresAt,
      table.lga,
      table.productId,
      table.ownerId,
    ),
    index('batches_is_flagged_idx').on(table.isFlagged),
  ],
);

export type Batch = typeof batches.$inferSelect;
export type NewBatch = typeof batches.$inferInsert;
