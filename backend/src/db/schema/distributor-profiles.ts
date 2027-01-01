import { index, jsonb, pgTable, text, timestamp, boolean } from 'drizzle-orm/pg-core';
import { user } from './auth';
import { farmerStorageEnum, profileVerificationStatusEnum } from './farmer-profiles';

export const distributorProfiles = pgTable(
  'distributor_profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    businessName: text('business_name').notNull(),
    phone: text('phone').notNull(),
    warehouseAddress: text('warehouse_address').notNull(),
    coverageLgas: jsonb('coverage_lgas').$type<string[]>().notNull().default([]),
    storageCapacity: farmerStorageEnum('storage_capacity').notNull(),
    verificationStatus: profileVerificationStatusEnum('verification_status')
      .notNull()
      .default('PENDING'),
    verificationNotes: text('verification_notes'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verifiedBy: text('verified_by').references(() => user.id, { onDelete: 'set null' }),
    onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('distributor_profiles_verification_status_idx').on(table.verificationStatus)],
);

export type DistributorProfile = typeof distributorProfiles.$inferSelect;
export type NewDistributorProfile = typeof distributorProfiles.$inferInsert;
