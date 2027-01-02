import { Injectable } from '@nestjs/common';
import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  distributorProfiles,
  user,
  type DistributorProfile,
  type NewDistributorProfile,
} from '../db/schema';
import type { VerifiedDistributorRow } from './distributors.util';

@Injectable()
export class DistributorProfilesRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findByUserId(userId: string): Promise<DistributorProfile | undefined> {
    const [profile] = await this.database.db
      .select()
      .from(distributorProfiles)
      .where(eq(distributorProfiles.userId, userId))
      .limit(1);
    return profile;
  }

  async insert(values: NewDistributorProfile): Promise<DistributorProfile | undefined> {
    const [created] = await this.database.db.insert(distributorProfiles).values(values).returning();
    return created;
  }

  async updateByUserId(
    userId: string,
    values: Partial<NewDistributorProfile> & { updatedAt: Date },
  ): Promise<DistributorProfile | undefined> {
    const [updated] = await this.database.db
      .update(distributorProfiles)
      .set(values)
      .where(eq(distributorProfiles.userId, userId))
      .returning();
    return updated;
  }

  /**
   * Public verified-distributor directory. Only projects safe business fields
   * (never phone, warehouse address or email). Optional `lga` matches coverage
   * LGAs or the distributor's home LGA.
   */
  async findVerifiedPublic(lga?: string): Promise<VerifiedDistributorRow[]> {
    const conditions: SQL[] = [
      eq(user.role, 'DISTRIBUTOR'),
      eq(user.isSuspended, false),
      eq(distributorProfiles.verificationStatus, 'VERIFIED'),
    ];
    if (lga !== undefined) {
      const lgaCondition = or(
        eq(user.lga, lga),
        sql`${distributorProfiles.coverageLgas} @> ${JSON.stringify([lga])}::jsonb`,
      );
      if (lgaCondition) {
        conditions.push(lgaCondition);
      }
    }

    return this.database.db
      .select({
        userId: distributorProfiles.userId,
        businessName: distributorProfiles.businessName,
        lga: user.lga,
        coverageLgas: distributorProfiles.coverageLgas,
        storageCapacity: distributorProfiles.storageCapacity,
      })
      .from(distributorProfiles)
      .innerJoin(user, eq(distributorProfiles.userId, user.id))
      .where(and(...conditions))
      .orderBy(asc(distributorProfiles.businessName), asc(distributorProfiles.userId));
  }
}
