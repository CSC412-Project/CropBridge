import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import type { UserRole } from '../db/schema';
import type {
  CreateDistributorProfileInput,
  UpdateDistributorProfileInput,
} from './distributor-profile.schemas';
import { resolveRequireVerification } from './distributor-verification';
import { DistributorProfilesRepository } from './distributor-profiles.repository';
import {
  toVerifiedDistributorResponse,
  type VerifiedDistributorResponse,
} from './distributors.util';

export { resolveRequireVerification } from './distributor-verification';

@Injectable()
export class DistributorProfilesService {
  constructor(
    private readonly profilesRepository: DistributorProfilesRepository = new DistributorProfilesRepository(),
    private readonly auditService: AuditService = new AuditService(),
  ) {}

  async create(
    userId: string,
    input: CreateDistributorProfileInput,
    actorRole: UserRole = 'DISTRIBUTOR',
  ) {
    if (await this.profilesRepository.findByUserId(userId)) {
      throw new ConflictException('Distributor profile already exists; use PATCH to update it');
    }
    const created = await this.profilesRepository.insert({ userId, ...input });
    if (!created) throw new Error('Failed to create distributor profile');
    await this.auditService.log({
      actorId: userId,
      actorRole,
      action: 'DISTRIBUTOR_PROFILE_SUBMITTED',
      entityType: 'distributor_profile',
      entityId: userId,
      metadata: { onboardingCompleted: created.onboardingCompleted },
    });
    return created;
  }

  async update(
    userId: string,
    input: UpdateDistributorProfileInput,
    actorRole: UserRole = 'DISTRIBUTOR',
  ) {
    if (!(await this.profilesRepository.findByUserId(userId))) {
      throw new NotFoundException('Distributor profile not found');
    }
    const updated = await this.profilesRepository.updateByUserId(userId, {
      ...input,
      updatedAt: new Date(),
    });
    if (!updated) throw new NotFoundException('Distributor profile not found');
    await this.auditService.log({
      actorId: userId,
      actorRole,
      action: 'DISTRIBUTOR_PROFILE_UPDATED',
      entityType: 'distributor_profile',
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
    if (!profile) throw new NotFoundException('Distributor profile not found');
    return profile;
  }

  async listVerified(lga?: string): Promise<VerifiedDistributorResponse[]> {
    const rows = await this.profilesRepository.findVerifiedPublic(lga);
    return rows.map(toVerifiedDistributorResponse);
  }

  async assertCanWholesale(userId: string): Promise<void> {
    const profile = await this.profilesRepository.findByUserId(userId);
    if (!profile || !profile.onboardingCompleted) {
      throw new ForbiddenException(
        'Complete distributor onboarding before placing a wholesale order',
      );
    }
    if (resolveRequireVerification() && profile.verificationStatus !== 'VERIFIED') {
      throw new ForbiddenException(
        'Distributor verification is required before placing a wholesale order',
      );
    }
  }
}
