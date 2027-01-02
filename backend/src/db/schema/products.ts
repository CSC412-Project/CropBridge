import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Catalogue of crops and traditional Akwa Ibom foods.
 * Heritage awareness content (story, prep guide, storage tips) lives directly here.
 */
export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    localName: text('local_name'),
    category: text('category').notNull(),
    imageUrl: text('image_url'),
    isHeritage: boolean('is_heritage').notNull().default(false),
    story: text('story'),
    prepGuide: text('prep_guide'),
    storageTips: text('storage_tips'),
    defaultShelfLifeHours: integer('default_shelf_life_hours').notNull(),
    nutritionalNotes: text('nutritional_notes'),
    culinaryUses: text('culinary_uses'),
    peakSeasons: integer('peak_seasons').array().default([]),
    seasonType: text('season_type').default('year_round'), // 'dry' | 'rainy' | 'year_round'
    sourcingNotes: text('sourcing_notes'),
    imageAlt: text('image_alt'),
    safeTempMinC: numeric('safe_temp_min_c', { precision: 5, scale: 2, mode: 'number' }),
    safeTempMaxC: numeric('safe_temp_max_c', { precision: 5, scale: 2, mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('products_default_shelf_life_hours_positive', sql`${table.defaultShelfLifeHours} > 0`),
    index('products_category_idx').on(table.category),
    index('products_is_heritage_idx').on(table.isHeritage),
    index('products_search_fts_idx').using(
      'gin',
      sql`to_tsvector('english', coalesce(${table.name}, '') || ' ' || coalesce(${table.localName}, '') || ' ' || coalesce(${table.category}, '') || ' ' || coalesce(${table.story}, '') || ' ' || coalesce(${table.nutritionalNotes}, '') || ' ' || coalesce(${table.culinaryUses}, ''))`,
    ),
  ],
);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
