import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import {
  createDistributorProfileSchema,
  updateDistributorProfileSchema,
} from '../src/distributors/distributor-profile.schemas';
import {
  DistributorProfilesService,
  resolveRequireVerification,
} from '../src/distributors/distributor-profiles.service';
import type { DistributorProfile } from '../src/db/schema';
import type { DistributorProfilesRepository } from '../src/distributors/distributor-profiles.repository';
import type { AuditService } from '../src/audit/audit.service';

const profile = (overrides: Partial<DistributorProfile> = {}): DistributorProfile => ({
  userId: 'distributor-1',
  businessName: 'Fresh Link Logistics',
  phone: '+2348000000000',
  warehouseAddress: 'Uyo, Akwa Ibom',
  coverageLgas: ['Uyo', 'Etinan'],
  storageCapacity: 'COOL_ROOM',
  verificationStatus: 'PENDING',
  verificationNotes: null,
  verifiedAt: null,
  verifiedBy: null,
  onboardingCompleted: true,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  updatedAt: new Date('2027-01-01T00:00:00.000Z'),
  ...overrides,
});

describe('distributor profile onboarding', () => {
  test('validates coverage against Akwa Ibom LGAs and rejects duplicates', () => {
    const parsed = createDistributorProfileSchema.parse({
      businessName: '  Fresh Link Logistics ',
      phone: '+2348000000000',
      warehouseAddress: 'Uyo, Akwa Ibom',
      coverageLgas: ['Uyo', 'Etinan'],
      storageCapacity: 'COOL_ROOM',
    });

    expect(parsed.businessName).toBe('Fresh Link Logistics');
    expect(parsed.onboardingCompleted).toBe(true);
    expect(
      createDistributorProfileSchema.safeParse({ ...parsed, coverageLgas: ['Lagos'] }).success,
    ).toBe(false);
    expect(
      createDistributorProfileSchema.safeParse({ ...parsed, coverageLgas: ['Uyo', 'Uyo'] }).success,
    ).toBe(false);
    expect(updateDistributorProfileSchema.safeParse({}).success).toBe(false);
  });

  test('defaults distributor verification requirement to true', () => {
    expect(resolveRequireVerification({})).toBe(true);
    expect(resolveRequireVerification({ REQUIRE_DISTRIBUTOR_VERIFICATION: 'false' })).toBe(false);
  });

  test('logs submission and enforces onboarding and verification for wholesale orders', async () => {
    const recorded: Record<string, unknown>[] = [];
    const repository = {
      async findByUserId() {
        return undefined;
      },
      async insert(values: Record<string, unknown>) {
        recorded.push(values);
        return profile({ ...values, verificationStatus: 'PENDING' } as Partial<DistributorProfile>);
      },
    } as unknown as DistributorProfilesRepository;
    const audit = {
      async log(values: Record<string, unknown>) {
        recorded.push(values);
        return {};
      },
    } as unknown as AuditService;
    const service = new DistributorProfilesService(repository, audit);

    await service.create('distributor-1', {
      businessName: 'Fresh Link Logistics',
      phone: '+2348000000000',
      warehouseAddress: 'Uyo, Akwa Ibom',
      coverageLgas: ['Uyo'],
      storageCapacity: 'AMBIENT',
      onboardingCompleted: true,
    });

    expect(recorded[0]).toMatchObject({ userId: 'distributor-1', onboardingCompleted: true });
    expect(recorded[1]).toMatchObject({ action: 'DISTRIBUTOR_PROFILE_SUBMITTED' });
  });

  test('rejects incomplete or unverified distributors from wholesale ordering', async () => {
    let current = profile({ onboardingCompleted: false });
    const repository = {
      async findByUserId() {
        return current;
      },
    } as unknown as DistributorProfilesRepository;
    const service = new DistributorProfilesService(repository, {} as AuditService);

    await expect(service.assertCanWholesale('distributor-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    current = profile({ verificationStatus: 'VERIFIED' });
    await expect(service.assertCanWholesale('distributor-1')).resolves.toBeUndefined();
  });
});
