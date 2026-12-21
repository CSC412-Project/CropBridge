import { describe, expect, test } from 'bun:test';
import { verifyPassword } from 'better-auth/crypto';
import { isAkwaIbomLga } from '../src/common/lgas';
import {
  DEMO_PRODUCTS,
  DEMO_USERS,
  SEED_BATCH_IDS,
  SEED_DEMO_PASSWORD,
  SEED_PRODUCT_IDS,
  buildSeedBatches,
  hashSeedPassword,
} from '../src/db/seed';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('seed data definitions', () => {
  test('demo users cover 2 farmers, 2 distributors and 1 customer across valid Akwa Ibom LGAs', () => {
    expect(DEMO_USERS).toHaveLength(5);
    expect(DEMO_USERS.filter((item) => item.role === 'FARMER')).toHaveLength(2);
    expect(DEMO_USERS.filter((item) => item.role === 'DISTRIBUTOR')).toHaveLength(2);
    expect(DEMO_USERS.filter((item) => item.role === 'CUSTOMER')).toHaveLength(1);
    expect(new Set(DEMO_USERS.map((item) => item.email)).size).toBe(5);
    expect(new Set(DEMO_USERS.map((item) => item.id)).size).toBe(5);
    expect([...new Set(DEMO_USERS.map((item) => item.lga))].sort()).toEqual([
      'Abak',
      'Eket',
      'Ikot Ekpene',
      'Itu',
      'Uyo',
    ]);
    for (const demo of DEMO_USERS) {
      expect(isAkwaIbomLga(demo.lga)).toBe(true);
      expect(demo.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      expect(demo.name.trim().length).toBeGreaterThan(0);
    }
    expect(SEED_DEMO_PASSWORD.length).toBeGreaterThanOrEqual(8);
  });

  test('demo password hashes and verifies with Better Auth crypto', async () => {
    const hash = await hashSeedPassword(SEED_DEMO_PASSWORD);
    expect(hash).not.toBe(SEED_DEMO_PASSWORD);
    expect(await verifyPassword({ hash, password: SEED_DEMO_PASSWORD })).toBe(true);
    expect(await verifyPassword({ hash, password: 'wrong-password' })).toBe(false);
  });

  test('demo products contain 10 crops with 6 heritage foods and complete awareness content', () => {
    expect(DEMO_PRODUCTS).toHaveLength(10);
    expect(DEMO_PRODUCTS.filter((item) => item.isHeritage)).toHaveLength(6);
    expect(new Set(DEMO_PRODUCTS.map((item) => item.id)).size).toBe(10);
    expect(new Set(DEMO_PRODUCTS.map((item) => item.name)).size).toBe(10);
    expect(DEMO_PRODUCTS.map((item) => item.name)).toEqual(
      expect.arrayContaining([
        'Afang',
        'Atama',
        'Editan',
        'Cocoyam',
        'Waterleaf',
        'Ukwa',
        'Ugu',
        'Uziza',
        'Native Pepper',
        'Plantain',
      ]),
    );

    for (const product of DEMO_PRODUCTS) {
      expect(product.id).toMatch(UUID_PATTERN);
      expect(product.name.trim().length).toBeGreaterThan(0);
      expect(product.localName.trim().length).toBeGreaterThan(0);
      expect(product.category.trim().length).toBeGreaterThan(0);
      expect(product.imageUrl.startsWith('/images/products/')).toBe(true);
      expect(product.story.trim().length).toBeGreaterThan(0);
      expect(product.prepGuide.trim().length).toBeGreaterThan(0);
      expect(product.storageTips.trim().length).toBeGreaterThan(0);
      expect(Number.isInteger(product.defaultShelfLifeHours)).toBe(true);
      expect(product.defaultShelfLifeHours).toBeGreaterThan(0);
    }
  });

  test('seed batch builder creates fresh, expiring-soon, expired and traced wholesale->distributor stock', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const seedBatches = buildSeedBatches(now);
    const usersById = new Map(DEMO_USERS.map((item) => [item.id, item]));
    const productIds = new Set(DEMO_PRODUCTS.map((item) => item.id));
    const batchesById = new Map(seedBatches.map((item) => [item.id, item]));

    expect(seedBatches).toHaveLength(6);
    expect(new Set(seedBatches.map((item) => item.id)).size).toBe(seedBatches.length);

    const statuses = new Set<string>();
    for (const batch of seedBatches) {
      expect(batch.id).toMatch(UUID_PATTERN);
      expect(productIds.has(batch.productId)).toBe(true);
      expect(usersById.has(batch.ownerId)).toBe(true);
      expect(isAkwaIbomLga(batch.lga)).toBe(true);
      expect(batch.unit.trim().length).toBeGreaterThan(0);
      expect(batch.quantityAvailable).toBeGreaterThan(0);
      expect(batch.unitPriceKobo).toBeGreaterThan(0);
      expect(batch.expiresAt.getTime()).toBeGreaterThan(batch.harvestedAt.getTime());

      const hoursLeft = (batch.expiresAt.getTime() - now.getTime()) / 3_600_000;
      if (hoursLeft <= 0) {
        statuses.add('EXPIRED');
      } else if (hoursLeft <= 48) {
        statuses.add('EXPIRING_SOON');
      } else {
        statuses.add('FRESH');
      }
    }
    expect(statuses).toEqual(new Set(['FRESH', 'EXPIRING_SOON', 'EXPIRED']));

    const child = batchesById.get(SEED_BATCH_IDS.traceChildDistributorCocoyam);
    const source = batchesById.get(SEED_BATCH_IDS.traceSourceFarmerCocoyam);
    expect(source).toBeDefined();
    expect(child).toBeDefined();
    expect(child?.sourceBatchId).toBe(source?.id);
    expect(child?.productId).toBe(source?.productId);
    expect(child?.unitPriceKobo).toBe(source?.unitPriceKobo);
    expect(child?.harvestedAt.getTime()).toBe(source?.harvestedAt.getTime());
    expect(child?.expiresAt.getTime()).toBe(source?.expiresAt.getTime());
    expect(child?.lga).toBe('Eket');
    expect(usersById.get(child?.ownerId ?? '')?.role).toBe('DISTRIBUTOR');
    expect(usersById.get(child?.ownerId ?? '')?.lga).toBe(child?.lga);
    expect(usersById.get(source?.ownerId ?? '')?.role).toBe('FARMER');

    const unrelatedSources = seedBatches.filter(
      (item) =>
        item.sourceBatchId !== null && item.id !== SEED_BATCH_IDS.traceChildDistributorCocoyam,
    );
    expect(unrelatedSources).toHaveLength(0);

    const expired = seedBatches.find((item) => item.id === SEED_BATCH_IDS.expiredFarmerPlantain);
    expect(expired?.productId).toBe(SEED_PRODUCT_IDS.plantain);
    expect(expired?.quantityAvailable).toBeGreaterThan(0);
  });

  test('seed batch builder is deterministic for the same now timestamp', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    expect(JSON.stringify(buildSeedBatches(now))).toBe(JSON.stringify(buildSeedBatches(now)));
  });
});
