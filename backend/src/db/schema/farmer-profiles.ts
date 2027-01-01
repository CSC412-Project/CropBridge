import { index, jsonb, pgEnum, pgTable, text, timestamp, boolean } from 'drizzle-orm/pg-core';
import { user } from './auth';

export const farmerStorageEnum = pgEnum('farmer_storage', ['AMBIENT', 'COOL_ROOM', 'CHILLED']);
export const profileVerificationStatusEnum = pgEnum('profile_verification_status', [
  'PENDING',
  'VERIFIED',
  'REJECTED',
]);

export const farmerProfiles = pgTable(
  'farmer_profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    farmName: text('farm_name').notNull(),
    phone: text('phone').notNull(),
    farmAddress: text('farm_address').notNull(),
    storageAvailable: farmerStorageEnum('storage_available').notNull(),
    primaryCrops: jsonb('primary_crops').$type<string[]>().notNull().default([]),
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
  (table) => [index('farmer_profiles_verification_status_idx').on(table.verificationStatus)],
);

export type FarmerProfile = typeof farmerProfiles.$inferSelect;
export type NewFarmerProfile = typeof farmerProfiles.$inferInsert;
