import { describe, expect, test } from 'bun:test';
import { listMarketplaceBatchesQuerySchema } from '../src/batches/batch.schemas';
import { toMarketplaceBatchResponse } from '../src/batches/batches.util';

const PRODUCT_ROW = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Afang',
  localName: 'Afang',
  category: 'Leafy Vegetables',
  imageUrl: '/images/products/afang.jpg',
  isHeritage: true,
  story: 'Heritage story',
  prepGuide: 'Prep guide',
  storageTips: 'Storage tips',
  defaultShelfLifeHours: 48,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-02T00:00:00.000Z'),
};

const BATCH_ROW = {
  id: '20000000-0000-4000-8000-000000000001',
  productId: PRODUCT_ROW.id,
  ownerId: 'seed-user-farmer-uyo',
  sourceBatchId: null,
  lga: 'Uyo',
  unit: 'basket',
  quantityAvailable: 12,
  unitPriceKobo: 250_000,
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-22T00:00:00.000Z'),
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  updatedAt: new Date('2026-12-20T00:00:00.000Z'),
};

describe('marketplace discovery query schema', () => {
  test('accepts empty query and all supported filters', () => {
    expect(listMarketplaceBatchesQuerySchema.parse({})).toEqual({});
    expect(
      listMarketplaceBatchesQuerySchema.parse({
        productId: PRODUCT_ROW.id,
        lga: 'Uyo',
        expiringSoon: 'true',
        heritage: 'false',
      }),
    ).toEqual({
      productId: PRODUCT_ROW.id,
      lga: 'Uyo',
      expiringSoon: true,
      heritage: false,
    });
    expect(listMarketplaceBatchesQuerySchema.parse({ expiringSoon: 'FALSE' })).toEqual({
      expiringSoon: false,
    });
  });

  test('parses multi-LGA, storage, minimum quantity and spoilage risk filters', () => {
    expect(
      listMarketplaceBatchesQuerySchema.parse({
        lgas: 'Uyo, Ikot Ekpene , Uyo',
        storageNeeds: 'CHILLED',
        minQuantity: '12',
        spoilageRisk: 'MEDIUM',
      }),
    ).toEqual({
      lgas: ['Uyo', 'Ikot Ekpene'],
      storageNeeds: 'CHILLED',
      minQuantity: 12,
      spoilageRisk: 'MEDIUM',
    });
    expect(listMarketplaceBatchesQuerySchema.parse({ minQuantity: '0' })).toEqual({
      minQuantity: 0,
    });
  });

  test('rejects non-Akwa Ibom LGAs, invalid UUIDs, and non-boolean flags', () => {
    expect(() => listMarketplaceBatchesQuerySchema.parse({ lga: 'Lagos' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ productId: 'not-a-uuid' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ expiringSoon: 'maybe' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ heritage: '1' })).toThrow();
  });

  test('rejects invalid multi-LGA, storage, quantity and spoilage risk filters', () => {
    expect(() => listMarketplaceBatchesQuerySchema.parse({ lgas: 'Uyo,Lagos' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ lgas: '' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ storageNeeds: 'FROZEN' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ minQuantity: '-1' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ minQuantity: '2.5' })).toThrow();
    expect(() => listMarketplaceBatchesQuerySchema.parse({ spoilageRisk: 'SEVERE' })).toThrow();
  });
});

describe('marketplace batch mapping', () => {
  test('maps joined batch/owner/product rows with freshness, NGN pricing and product info', () => {
    const mapped = toMarketplaceBatchResponse(
      { batch: BATCH_ROW, ownerName: 'Emmanuel Akpan', product: PRODUCT_ROW },
      {
        now: new Date('2026-12-20T06:00:00.000Z'),
        thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
      },
    );

    expect(mapped.id).toBe(BATCH_ROW.id);
    expect(mapped.ownerId).toBe(BATCH_ROW.ownerId);
    expect(mapped.ownerName).toBe('Emmanuel Akpan');
    expect(mapped.lga).toBe('Uyo');
    expect(mapped.hoursLeft).toBe(42);
    expect(mapped.freshnessStatus).toBe('EXPIRING_SOON');
    expect(mapped.discountPercent).toBe(20);
    expect(mapped.unitPrice).toBe(2500);
    expect(mapped.effectiveUnitPrice).toBe(2000);
    expect(mapped.effectiveUnitPriceKobo).toBe(200_000);
    expect(mapped.currency).toBe('NGN');
    expect(mapped.isBuyable).toBe(true);
    expect(mapped.product).toEqual({
      id: PRODUCT_ROW.id,
      name: 'Afang',
      localName: 'Afang',
      category: 'Leafy Vegetables',
      imageUrl: '/images/products/afang.jpg',
      isHeritage: true,
    });
    expect(Object.keys(mapped.product)).not.toContain('story');
  });
});
