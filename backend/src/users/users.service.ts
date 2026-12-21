import { Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { toPublicUser, type PublicUser } from '../auth/auth.types';
import { getDb } from '../db';
import { user } from '../db/schema';
import type { UpdateMeInput } from './user.schemas';

@Injectable()
export class UsersService {
  /** Update the authenticated user's editable profile fields (name/lga). */
  async updateMe(userId: string, input: UpdateMeInput): Promise<PublicUser> {
    const db = getDb();
    const updates: { name?: string; lga?: string; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) {
      updates.name = input.name;
    }
    if (input.lga !== undefined) {
      updates.lga = input.lga;
    }

    const [updated] = await db.update(user).set(updates).where(eq(user.id, userId)).returning();

    if (!updated) {
      throw new NotFoundException('User not found');
    }

    return toPublicUser(updated);
  }
}
