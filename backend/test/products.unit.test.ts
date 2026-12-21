import { describe, expect, test } from 'bun:test';
import {
  listProductsQuerySchema,
  productDetailQuerySchema,
  productIdParamSchema,
} from '../src/products/product.schemas';
import {
  escapeLikePattern,
  toProductResponse,
  toRetailBatchResponse,
} from '../src/products/products.util';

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
  ownerId: 'seed-user-distributor-eket',
  sourceBatchId: '20000000-0000-4000-8000-000000000000',
  lga: 'Eket',
  unit: 'bundle',
  quantityAvailable: 12,
  unitPriceKobo: 250_000,
  harvestedAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: new Date('2026-12-22T00:00:00.000Z'),
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  updatedAt: new Date('2026-12-20T00:00:00.000Z'),
};

describe('product query schemas', () => {
  test('parse list filters including boolean heritage strings', () => {
    expect(listProductsQuerySchema.parse({})).toEqual({});
    expect(
      listProductsQuerySchema.parse({
        heritage: 'true',
        category: '  Leafy Vegetables ',
        search: ' Afang ',
      }),
    ).toEqual({
      heritage: true,
      category: 'Leafy Vegetables',
      search: 'Afang',
    });
    expect(listProductsQuerySchema.parse({ heritage: 'FALSE' })).toEqual({ heritage: false });
    expect(listProductsQuerySchema.parse({ heritage: true })).toEqual({ heritage: true });
  });

  test('reject invalid list filters', () => {
    expect(() => listProductsQuerySchema.parse({ heritage: 'maybe' })).toThrow();
    expect(() => listProductsQuerySchema.parse({ category: '   ' })).toThrow();
    expect(() => listProductsQuerySchema.parse({ search: '' })).toThrow();
  });

  test('validate detail LGA against the 31 Akwa Ibom LGAs and UUID params', () => {
    expect(productDetailQuerySchema.parse({})).toEqual({});
    expect(productDetailQuerySchema.parse({ lga: 'Uyo' })).toEqual({ lga: 'Uyo' });
    expect(() => productDetailQuerySchema.parse({ lga: 'Lagos' })).toThrow();
    expect(productIdParamSchema.parse({ id: PRODUCT_ROW.id }).id).toBe(PRODUCT_ROW.id);
    expect(() => productIdParamSchema.parse({ id: 'not-a-uuid' })).toThrow();
  });
});

describe('product mapping utilities', () => {
  test('maps product rows to raw JSON fields without wrappers', () => {
    expect(toProductResponse(PRODUCT_ROW)).toEqual({
      id: PRODUCT_ROW.id,
      name: 'Afang',
      localName: 'Afang',
      category: 'Leafy Vegetables',
      imageUrl: '/images/products/afang.jpg',
      isHeritage: true,
      story: 'Heritage story',
      prepGuide: 'Prep guide',
      storageTips: 'Storage tips',
      defaultShelfLifeHours: 48,
      createdAt: PRODUCT_ROW.createdAt,
      updatedAt: PRODUCT_ROW.updatedAt,
    });
  });

  test('maps retail batches with compute-on-read freshness and NGN pricing', () => {
    const mapped = toRetailBatchResponse(
      { batch: BATCH_ROW, ownerName: 'Idongesit Effiong' },
      {
        now: new Date('2026-12-20T06:00:00.000Z'),
        thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 },
      },
    );

    expect(mapped.id).toBe(BATCH_ROW.id);
    expect(mapped.ownerName).toBe('Idongesit Effiong');
    expect(mapped.sourceBatchId).toBe(BATCH_ROW.sourceBatchId);
    expect(mapped.hoursLeft).toBe(42);
    expect(mapped.freshnessStatus).toBe('EXPIRING_SOON');
    expect(mapped.discountPercent).toBe(20);
    expect(mapped.unitPriceKobo).toBe(250_000);
    expect(mapped.effectiveUnitPriceKobo).toBe(200_000);
    expect(mapped.unitPrice).toBe(2500);
    expect(mapped.effectiveUnitPrice).toBe(2000);
    expect(mapped.currency).toBe('NGN');
    expect(mapped.isBuyable).toBe(true);
  });

  test('escapes LIKE wildcard characters in search input', () => {
    expect(escapeLikePattern('Afang')).toBe('Afang');
    expect(escapeLikePattern('100%_off\\')).toBe('100\\%\\_off\\\\');
  });
});
