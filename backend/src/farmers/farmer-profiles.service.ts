import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { UserRole } from '../db/schema';
import type { CreateFarmerProfileInput, UpdateFarmerProfileInput } from './farmer-profile.schemas';
import { FarmerProfilesRepository } from './farmer-profiles.repository';

@Injectable()
export class FarmerProfilesService {
  constructor(
    private readonly profilesRepository: FarmerProfilesRepository = new FarmerProfilesRepository(),
    private readonly auditService: AuditService = new AuditService(),
  ) {}

  async create(userId: string, input: CreateFarmerProfileInput, actorRole: UserRole = 'FARMER') {
    const existing = await this.profilesRepository.findByUserId(userId);
    if (existing) {
      throw new ConflictException('Farmer profile already exists; use PATCH to update it');
    }

    const created = await this.profilesRepository.insert({
      userId,
      farmName: input.farmName,
      phone: input.phone,
      farmAddress: input.farmAddress,
      storageAvailable: input.storageAvailable,
      primaryCrops: input.primaryCrops,
      onboardingCompleted: input.onboardingCompleted,
    });
    if (!created) throw new Error('Failed to create farmer profile');

    await this.auditService.log({
      actorId: userId,
      actorRole,
      action: 'FARMER_PROFILE_SUBMITTED',
      entityType: 'farmer_profile',
      entityId: userId,
      metadata: { onboardingCompleted: created.onboardingCompleted },
    });
    return created;
  }

  async update(userId: string, input: UpdateFarmerProfileInput, actorRole: UserRole = 'FARMER') {
    const existing = await this.profilesRepository.findByUserId(userId);
    if (!existing) throw new NotFoundException('Farmer profile not found');
    const updated = await this.profilesRepository.updateByUserId(userId, {
      ...input,
      updatedAt: new Date(),
    });
    if (!updated) throw new NotFoundException('Farmer profile not found');

    await this.auditService.log({
      actorId: userId,
      actorRole,
      action: 'FARMER_PROFILE_UPDATED',
      entityType: 'farmer_profile',
      entityId: userId,
      metadata: {
        changedFields: Object.keys(input),
        onboardingCompleted: updated.onboardingCompleted,
      },
    });
    return updated;
  }

  async get(userId: string) {
    const profile = await this.profilesRepository.findByUserId(userId);
    if (!profile) throw new NotFoundException('Farmer profile not found');
    return profile;
  }

  async assertCanList(userId: string): Promise<void> {
    const profile = await this.profilesRepository.findByUserId(userId);
    if (!profile || !profile.onboardingCompleted) {
      throw new ForbiddenException('Complete farmer onboarding before listing a batch');
    }
    if (resolveRequireVerification() && profile.verificationStatus !== 'VERIFIED') {
      throw new ForbiddenException('Farmer verification is required before listing a batch');
    }
  }
}

export function resolveRequireVerification(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const value = env.REQUIRE_FARMER_VERIFICATION?.trim().toLowerCase();
  return value === undefined || value === '' || value === 'true';
}
