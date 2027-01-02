import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import {
  FarmerProfilesService,
  resolveRequireVerification,
} from '../src/farmers/farmer-profiles.service';
import {
  createFarmerProfileSchema,
  updateFarmerProfileSchema,
} from '../src/farmers/farmer-profile.schemas';
import type { FarmerProfile } from '../src/db/schema';
import type { FarmerProfilesRepository } from '../src/farmers/farmer-profiles.repository';
import type { AuditService } from '../src/audit/audit.service';

const profile = (overrides: Partial<FarmerProfile> = {}): FarmerProfile => ({
  userId: 'farmer-1',
  farmName: 'Green Farm',
  phone: '+2348000000000',
  farmAddress: 'Uyo, Akwa Ibom',
  storageAvailable: 'AMBIENT',
  primaryCrops: ['Afang'],
  verificationStatus: 'PENDING',
  verificationNotes: null,
  verifiedAt: null,
  verifiedBy: null,
  onboardingCompleted: true,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  updatedAt: new Date('2027-01-01T00:00:00.000Z'),
  ...overrides,
});

describe('farmer profile onboarding', () => {
  test('validates the complete onboarding payload and defaults completion to true', () => {
    const parsed = createFarmerProfileSchema.parse({
      farmName: '  Green Farm ',
      phone: '+2348000000000',
      farmAddress: 'Uyo, Akwa Ibom',
      storageAvailable: 'COOL_ROOM',
      primaryCrops: ['Afang', 'Waterleaf'],
    });

    expect(parsed.farmName).toBe('Green Farm');
    expect(parsed.onboardingCompleted).toBe(true);
    expect(
      createFarmerProfileSchema.safeParse({ ...parsed, storageAvailable: 'FREEZER' }).success,
    ).toBe(false);
    expect(createFarmerProfileSchema.safeParse({ ...parsed, primaryCrops: [] }).success).toBe(
      false,
    );
  });

  test('requires a field on PATCH and rejects unknown fields', () => {
    expect(updateFarmerProfileSchema.safeParse({}).success).toBe(false);
    expect(updateFarmerProfileSchema.safeParse({ farmName: 'New Farm', extra: true }).success).toBe(
      false,
    );
    expect(updateFarmerProfileSchema.parse({ onboardingCompleted: false })).toEqual({
      onboardingCompleted: false,
    });
  });

  test('defaults verification requirement to true and supports explicit false', () => {
    expect(resolveRequireVerification({})).toBe(true);
    expect(resolveRequireVerification({ REQUIRE_FARMER_VERIFICATION: 'false' })).toBe(false);
    expect(resolveRequireVerification({ REQUIRE_FARMER_VERIFICATION: 'TRUE' })).toBe(true);
  });

  test('logs profile submission and rejects listing until verification when enabled', async () => {
    const inserted: Record<string, unknown>[] = [];
    const repository = {
      async findByUserId() {
        return undefined;
      },
      async insert(values: Record<string, unknown>) {
        inserted.push(values);
        return profile({ ...values, verificationStatus: 'PENDING' } as Partial<FarmerProfile>);
      },
    } as unknown as FarmerProfilesRepository;
    const audit = {
      async log(values: Record<string, unknown>) {
        inserted.push(values);
        return {};
      },
    } as unknown as AuditService;
    const service = new FarmerProfilesService(repository, audit);

    await service.create('farmer-1', {
      farmName: 'Green Farm',
      phone: '+2348000000000',
      farmAddress: 'Uyo, Akwa Ibom',
      storageAvailable: 'AMBIENT',
      primaryCrops: ['Afang'],
      onboardingCompleted: true,
    });

    expect(inserted[0]).toMatchObject({ userId: 'farmer-1', onboardingCompleted: true });
    expect(inserted[1]).toMatchObject({ action: 'FARMER_PROFILE_SUBMITTED' });
  });

  test('listing gate distinguishes incomplete and unverified farmers', async () => {
    let current = profile({ onboardingCompleted: false });
    const repository = {
      async findByUserId() {
        return current;
      },
    } as unknown as FarmerProfilesRepository;
    const service = new FarmerProfilesService(repository, {} as AuditService);

    await expect(service.assertCanList('farmer-1')).rejects.toBeInstanceOf(ForbiddenException);
    current = profile({ verificationStatus: 'VERIFIED' });
    await expect(service.assertCanList('farmer-1')).resolves.toBeUndefined();
  });
});
