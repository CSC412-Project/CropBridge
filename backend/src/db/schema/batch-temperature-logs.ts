import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { batches } from './batches';

/**
 * Manually recorded cold-chain temperature observations for a batch.
 * Breach detection is computed server-side and stored for auditability and
 * spoilage-risk escalation; no IoT sensors or MQTT brokers are involved.
 */
export const batchTemperatureLogs = pgTable(
  'batch_temperature_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'restrict' }),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    recordedTempC: numeric('recorded_temp_c', { precision: 6, scale: 2, mode: 'number' }).notNull(),
    storageCondition: text('storage_condition').notNull(),
    temperatureBreach: boolean('temperature_breach').notNull().default(false),
    note: text('note'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'batch_temperature_logs_storage_condition_valid',
      sql`${table.storageCondition} IN ('AMBIENT', 'COOL_ROOM', 'CHILLED')`,
    ),
    index('batch_temperature_logs_batch_id_idx').on(table.batchId),
    index('batch_temperature_logs_batch_recorded_at_idx').on(table.batchId, table.recordedAt),
    index('batch_temperature_logs_breach_idx').on(table.temperatureBreach, table.recordedAt),
  ],
);

export type BatchTemperatureLog = typeof batchTemperatureLogs.$inferSelect;
export type NewBatchTemperatureLog = typeof batchTemperatureLogs.$inferInsert;
