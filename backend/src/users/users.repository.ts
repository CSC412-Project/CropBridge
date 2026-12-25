import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { user, type User } from '../db/schema';

export interface ProfileUpdateValues {
  name?: string;
  lga?: string;
  updatedAt: Date;
}

/** Persistence access for authenticated user profiles. */
@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async updateProfile(userId: string, values: ProfileUpdateValues): Promise<User | undefined> {
    const [updated] = await this.database.db
      .update(user)
      .set(values)
      .where(eq(user.id, userId))
      .returning();
    return updated;
  }
}
