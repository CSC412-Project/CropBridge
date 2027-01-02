import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { farmerProfiles, type FarmerProfile, type NewFarmerProfile } from '../db/schema';

@Injectable()
export class FarmerProfilesRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findByUserId(userId: string): Promise<FarmerProfile | undefined> {
    const [profile] = await this.database.db
      .select()
      .from(farmerProfiles)
      .where(eq(farmerProfiles.userId, userId))
      .limit(1);
    return profile;
  }

  async insert(values: NewFarmerProfile): Promise<FarmerProfile | undefined> {
    const [created] = await this.database.db.insert(farmerProfiles).values(values).returning();
    return created;
  }

  async updateByUserId(
    userId: string,
    values: Partial<NewFarmerProfile> & { updatedAt: Date },
  ): Promise<FarmerProfile | undefined> {
    const [updated] = await this.database.db
      .update(farmerProfiles)
      .set(values)
      .where(eq(farmerProfiles.userId, userId))
      .returning();
    return updated;
  }
}
