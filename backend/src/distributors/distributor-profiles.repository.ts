import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  distributorProfiles,
  type DistributorProfile,
  type NewDistributorProfile,
} from '../db/schema';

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
}
