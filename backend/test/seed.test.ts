import { describe, expect, test } from 'bun:test';
import { verifyPassword } from 'better-auth/crypto';
import { isAkwaIbomLga } from '../src/common/lgas';
import {
  DEMO_DISTRIBUTOR_PROFILES,
  DEMO_FARMER_PROFILES,
  DEMO_PRODUCTS,
  DEMO_USERS,
  SEED_BATCH_IDS,
  SEED_DEMO_PASSWORD,
  SEED_PRODUCT_IDS,
  buildSeedAuditLogs,
  buildSeedBatches,
  buildSeedOrders,
  buildSeedQuotes,
  buildSeedTemperatureLogs,
  hashSeedPassword,
  assertSeedAllowed,
} from '../src/db/seed';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('seed data definitions', () => {
  test('refuses production seeding unless explicitly overridden', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(
      /Refusing to seed production/,
    );
    expect(() =>
      assertSeedAllowed({ NODE_ENV: 'production', ALLOW_PRODUCTION_SEED: 'true' }),
    ).not.toThrow();
    expect(() => assertSeedAllowed({ NODE_ENV: 'test' })).not.toThrow();
  });

  test('demo users cover 1 admin, 3 farmers, 3 distributors and 1 customer across valid Akwa Ibom LGAs', () => {
    expect(DEMO_USERS).toHaveLength(8);
    expect(DEMO_USERS.filter((item) => item.role === 'ADMIN')).toHaveLength(1);
    expect(DEMO_USERS.filter((item) => item.role === 'FARMER')).toHaveLength(3);
    expect(DEMO_USERS.filter((item) => item.role === 'DISTRIBUTOR')).toHaveLength(3);
    expect(DEMO_USERS.filter((item) => item.role === 'CUSTOMER')).toHaveLength(1);
    expect(new Set(DEMO_USERS.map((item) => item.email)).size).toBe(8);
    expect(new Set(DEMO_USERS.map((item) => item.id)).size).toBe(8);
    expect([...new Set(DEMO_USERS.map((item) => item.lga))].sort()).toEqual([
      'Abak',
      'Eket',
      'Etinan',
      'Ikot Ekpene',
      'Itu',
      'Oron',
      'Uyo',
    ]);
    for (const demo of DEMO_USERS) {
      expect(isAkwaIbomLga(demo.lga)).toBe(true);
      expect(demo.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
      expect(demo.name.trim().length).toBeGreaterThan(0);
    }
    expect(SEED_DEMO_PASSWORD.length).toBeGreaterThanOrEqual(8);
  });

  test('farmer and distributor profiles include 2 verified and 1 pending each with valid LGAs', () => {
    const usersById = new Map(DEMO_USERS.map((item) => [item.id, item]));

    expect(DEMO_FARMER_PROFILES).toHaveLength(3);
    expect(
      DEMO_FARMER_PROFILES.filter((profile) => profile.verificationStatus === 'VERIFIED'),
    ).toHaveLength(2);
    expect(
      DEMO_FARMER_PROFILES.filter((profile) => profile.verificationStatus === 'PENDING'),
    ).toHaveLength(1);
    for (const profile of DEMO_FARMER_PROFILES) {
      expect(usersById.get(profile.userId)?.role).toBe('FARMER');
      expect(profile.onboardingCompleted).toBe(true);
      if (profile.verificationStatus === 'VERIFIED') {
        expect(usersById.get(profile.verifiedBy ?? '')?.role).toBe('ADMIN');
      } else {
        expect(profile.verifiedBy).toBeNull();
      }
    }

    expect(DEMO_DISTRIBUTOR_PROFILES).toHaveLength(3);
    expect(
      DEMO_DISTRIBUTOR_PROFILES.filter((profile) => profile.verificationStatus === 'VERIFIED'),
    ).toHaveLength(2);
    expect(
      DEMO_DISTRIBUTOR_PROFILES.filter((profile) => profile.verificationStatus === 'PENDING'),
    ).toHaveLength(1);
    for (const profile of DEMO_DISTRIBUTOR_PROFILES) {
      expect(usersById.get(profile.userId)?.role).toBe('DISTRIBUTOR');
      expect(profile.onboardingCompleted).toBe(true);
      expect(profile.coverageLgas.length).toBeGreaterThan(0);
      for (const lga of profile.coverageLgas) {
        expect(isAkwaIbomLga(lga)).toBe(true);
      }
      if (profile.verificationStatus === 'VERIFIED') {
        expect(usersById.get(profile.verifiedBy ?? '')?.role).toBe('ADMIN');
      } else {
        expect(profile.verifiedBy).toBeNull();
      }
    }
  });

  test('demo password hashes and verifies with Better Auth crypto', async () => {
    const hash = await hashSeedPassword(SEED_DEMO_PASSWORD);
    expect(hash).not.toBe(SEED_DEMO_PASSWORD);
    expect(await verifyPassword({ hash, password: SEED_DEMO_PASSWORD })).toBe(true);
    expect(await verifyPassword({ hash, password: 'wrong-password' })).toBe(false);
  });

  test('demo products contain 10 crops with 6 heritage foods and complete archive/cold-chain content', () => {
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
      expect(product.imageAlt.trim().length).toBeGreaterThanOrEqual(10);
      expect(product.story.trim().length).toBeGreaterThan(0);
      expect(product.prepGuide.trim().length).toBeGreaterThan(0);
      expect(product.storageTips.trim().length).toBeGreaterThan(0);
      expect(product.nutritionalNotes.trim().length).toBeGreaterThan(0);
      expect(product.culinaryUses.trim().length).toBeGreaterThan(0);
      expect(product.sourcingNotes.trim().length).toBeGreaterThan(0);
      expect(product.peakSeasons.length).toBeGreaterThan(0);
      for (const month of product.peakSeasons) {
        expect(month).toBeGreaterThanOrEqual(1);
        expect(month).toBeLessThanOrEqual(12);
      }
      expect(['dry', 'rainy', 'year_round']).toContain(product.seasonType);
      expect(product.safeTempMaxC).toBeGreaterThan(product.safeTempMinC);
      expect(Number.isInteger(product.defaultShelfLifeHours)).toBe(true);
      expect(product.defaultShelfLifeHours).toBeGreaterThan(0);
    }
  });

  test('seed batch builder creates fresh, expiring-soon, expired, storage/pickup and traced stock', () => {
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
      expect(['AMBIENT', 'COOL_ROOM', 'CHILLED']).toContain(batch.storageNeeds);
      expect(['AMBIENT', 'COOL_ROOM', 'CHILLED']).toContain(batch.actualStorage);
      expect(batch.pickupWindowEnd.getTime()).toBeGreaterThan(batch.pickupWindowStart.getTime());
      expect(batch.pickupWindowEnd.getTime()).toBeLessThanOrEqual(batch.expiresAt.getTime());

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
    expect(child?.storageNeeds).toBe(source?.storageNeeds);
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

  test('seed orders, quotes, temperature logs and audit logs are valid and deterministic', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');
    const orders = buildSeedOrders(now);
    const quotes = buildSeedQuotes(now);
    const tempLogs = buildSeedTemperatureLogs(now);
    const auditLogs = buildSeedAuditLogs(now);
    const batchIds = new Set(buildSeedBatches(now).map((b) => b.id));
    const userIds = new Set(DEMO_USERS.map((u) => u.id));

    expect(orders).toHaveLength(2);
    for (const order of orders) {
      expect(order.id).toMatch(UUID_PATTERN);
      expect(order.item.id).toMatch(UUID_PATTERN);
      expect(batchIds.has(order.item.batchId)).toBe(true);
      expect(userIds.has(order.buyerId)).toBe(true);
      expect(userIds.has(order.sellerId)).toBe(true);
      expect(isAkwaIbomLga(order.deliveryLga)).toBe(true);
      expect(order.currency).toBe('NGN');
      expect(order.events.length).toBeGreaterThanOrEqual(2);
      expect(order.events[0]?.fromStatus).toBeNull();
      expect(order.events[0]?.toStatus).toBe('PENDING');
      expect(order.events[order.events.length - 1]?.toStatus).toBe(order.status);
    }

    expect(quotes).toHaveLength(2);
    expect(quotes.map((q) => q.status).sort()).toEqual(['ACCEPTED', 'OPEN']);
    for (const quote of quotes) {
      expect(quote.id).toMatch(UUID_PATTERN);
      expect(batchIds.has(quote.batchId)).toBe(true);
      expect(quote.offeredUnitPriceKobo).toBeGreaterThan(0);
      expect(quote.quantity).toBeGreaterThan(0);
      expect(quote.expiresAt.getTime()).toBeGreaterThan(now.getTime());
    }

    expect(tempLogs).toHaveLength(2);
    expect(tempLogs.filter((log) => log.temperatureBreach)).toHaveLength(1);
    expect(tempLogs.filter((log) => !log.temperatureBreach)).toHaveLength(1);
    for (const log of tempLogs) {
      expect(log.id).toMatch(UUID_PATTERN);
      expect(batchIds.has(log.batchId)).toBe(true);
      expect(userIds.has(log.recordedBy)).toBe(true);
    }

    expect(auditLogs.length).toBeGreaterThanOrEqual(4);
    for (const log of auditLogs) {
      expect(log.id).toMatch(UUID_PATTERN);
      expect(userIds.has(log.actorId)).toBe(true);
    }

    expect(JSON.stringify(buildSeedBatches(now))).toBe(JSON.stringify(buildSeedBatches(now)));
    expect(JSON.stringify(buildSeedOrders(now))).toBe(JSON.stringify(buildSeedOrders(now)));
    expect(JSON.stringify(buildSeedQuotes(now))).toBe(JSON.stringify(buildSeedQuotes(now)));
    expect(JSON.stringify(buildSeedTemperatureLogs(now))).toBe(
      JSON.stringify(buildSeedTemperatureLogs(now)),
    );
    expect(JSON.stringify(buildSeedAuditLogs(now))).toBe(JSON.stringify(buildSeedAuditLogs(now)));
  });
});
