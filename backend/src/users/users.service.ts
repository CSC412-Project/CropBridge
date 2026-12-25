import { Injectable, NotFoundException } from '@nestjs/common';
import { toPublicUser, type PublicUser } from '../auth/auth.types';
import type { UpdateMeInput } from './user.schemas';
import { UsersRepository } from './users.repository';

@Injectable()
export class UsersService {
  constructor(private readonly usersRepository: UsersRepository = new UsersRepository()) {}

  /** Update the authenticated user's editable profile fields (name/lga). */
  async updateMe(userId: string, input: UpdateMeInput): Promise<PublicUser> {
    const updates: { name?: string; lga?: string; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) {
      updates.name = input.name;
    }
    if (input.lga !== undefined) {
      updates.lga = input.lga;
    }

    const updated = await this.usersRepository.updateProfile(userId, updates);

    if (!updated) {
      throw new NotFoundException('User not found');
    }

    return toPublicUser(updated);
  }
}
