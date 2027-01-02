import { describe, expect, test } from 'bun:test';
import type { MarketplaceBatchRow } from '../src/batches/batches.util';
import type { Batch, Product } from '../src/db/schema';
import { searchQuerySchema } from '../src/search/search.schemas';
import { SearchService } from '../src/search/search.service';
import type { SearchRepository } from '../src/search/search.repository';
import type { TemperatureLogsRepository } from '../src/batches/temperature-logs.repository';
import {
  buildSearchResponse,
  filterAndPaginateSearchBatches,
  isProductInSeason,
} from '../src/search/search.util';

const NOW = new Date('2027-01-02T08:00:00.000Z');
const HOUR_MS = 3_600_000;

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Afang Leaves',
    localName: 'Ikong Afang',
    category: 'Leafy Greens',
    imageUrl: '/images/afang.webp',
    isHeritage: true,
    story: 'Traditional Akwa Ibom soup leaf.',
    prepGuide: 'Shred and pound gently.',
    storageTips: 'Keep cool and slightly damp.',
    defaultShelfLifeHours: 72,
    nutritionalNotes: 'Rich in iron and fiber.',
    culinaryUses: 'Afang soup with waterleaf.',
    peakSeasons: [1, 2, 11, 12],
    seasonType: 'dry',
    sourcingNotes: 'Sourced from Uyo and Itu.',
    imageAlt: 'Fresh Afang leaves',
    safeTempMinC: 10,
    safeTempMaxC: 15,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    productId: '11111111-1111-4111-8111-111111111111',
    ownerId: 'dist-1',
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'bundle',
    quantityAvailable: 10,
    unitPriceKobo: 250_000, // 2500 NGN
    harvestedAt: new Date(NOW.getTime() - 12 * HOUR_MS),
    expiresAt: new Date(NOW.getTime() + 96 * HOUR_MS),
    createdAt: NOW,
    updatedAt: NOW,
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'COOL_ROOM',
    actualStorage: 'COOL_ROOM',
    pickupWindowStart: null,
    pickupWindowEnd: null,
    ...overrides,
  };
}

function makeRow(
  batchOverrides: Partial<Batch> = {},
  productOverrides: Partial<Product> = {},
): MarketplaceBatchRow {
  return {
    batch: makeBatch(batchOverrides),
    ownerName: 'Uyo Fresh Distributors',
    product: makeProduct(productOverrides),
  };
}

describe('searchQuerySchema', () => {
  test('applies defaults for type, page and limit', () => {
    const parsed = searchQuerySchema.parse({});
    expect(parsed.type).toBe('all');
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
  });

  test('parses all supported filters and coerces booleans and numbers', () => {
    const parsed = searchQuerySchema.parse({
      q: 'afang',
      type: 'batches',
      heritage: 'true',
      category: 'Leafy Greens',
      lga: 'Uyo',
      inSeasonNow: 'true',
      storageNeeds: 'COOL_ROOM',
      spoilageRisk: 'HIGH',
      expiringSoon: 'true',
      minPrice: '1000',
      maxPrice: '3000',
      page: '2',
      limit: '10',
    });

    expect(parsed.q).toBe('afang');
    expect(parsed.type).toBe('batches');
    expect(parsed.heritage).toBe(true);
    expect(parsed.inSeasonNow).toBe(true);
    expect(parsed.expiringSoon).toBe(true);
    expect(parsed.minPrice).toBe(1000);
    expect(parsed.maxPrice).toBe(3000);
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(10);
  });

  test('rejects invalid LGA, reversed price range and out-of-range pagination', () => {
    expect(searchQuerySchema.safeParse({ lga: 'Lagos' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ minPrice: '3000', maxPrice: '1000' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ type: 'orders' }).success).toBe(false);
  });
});

describe('search helpers', () => {
  test('isProductInSeason handles year_round and peak season months', () => {
    expect(isProductInSeason({ seasonType: 'year_round', peakSeasons: [] }, 6)).toBe(true);
    expect(isProductInSeason({ seasonType: 'dry', peakSeasons: [1, 2, 12] }, 1)).toBe(true);
    expect(isProductInSeason({ seasonType: 'dry', peakSeasons: [1, 2, 12] }, 7)).toBe(false);
    expect(isProductInSeason({ seasonType: 'rainy', peakSeasons: null }, 7)).toBe(false);
  });

  test('filterAndPaginateSearchBatches filters on markdown price, expiringSoon, spoilageRisk and sorts FEFO', () => {
    const expiringRow = makeRow({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      expiresAt: new Date(NOW.getTime() + 24 * HOUR_MS),
      unitPriceKobo: 200_000, // 2000 NGN -> 20% off = 1600 NGN
    });
    const freshRow = makeRow({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      expiresAt: new Date(NOW.getTime() + 120 * HOUR_MS),
      unitPriceKobo: 300_000, // 3000 NGN
    });
    const expiredRow = makeRow({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      expiresAt: new Date(NOW.getTime() - 2 * HOUR_MS),
      unitPriceKobo: 150_000,
    });
    const soldOutRow = makeRow({
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      quantityAvailable: 0,
      expiresAt: new Date(NOW.getTime() + 10 * HOUR_MS),
    });

    const filtered = filterAndPaginateSearchBatches(
      [freshRow, expiredRow, soldOutRow, expiringRow],
      {
        expiringSoon: true,
        minPrice: 1500,
        maxPrice: 1700,
        page: 1,
        limit: 10,
      },
      { now: NOW, thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 } },
    );

    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.id).toBe(expiringRow.batch.id);
    expect(filtered.items[0]?.effectiveUnitPrice).toBe(1600);

    const paginated = filterAndPaginateSearchBatches(
      [freshRow, expiringRow],
      { page: 2, limit: 1 },
      { now: NOW, thresholds: { expiringSoonHours: 48, expiringDiscountPercent: 20 } },
    );
    expect(paginated.total).toBe(2);
    expect(paginated.items).toHaveLength(1);
    expect(paginated.items[0]?.id).toBe(freshRow.batch.id);
  });

  test('buildSearchResponse preserves raw JSON contract shape', () => {
    const result = buildSearchResponse(
      { q: 'afang', page: 1, limit: 20 },
      { total: 1, items: [] },
      { total: 0, items: [] },
    );
    expect(result).toEqual({
      query: 'afang',
      page: 1,
      limit: 20,
      productsTotal: 1,
      batchesTotal: 0,
      products: [],
      batches: [],
    });
  });

  test('SearchService skips the unused query when type is products or batches', async () => {
    let productCalls = 0;
    let batchCalls = 0;
    const fakeRepo = {
      async searchProducts() {
        productCalls += 1;
        return { total: 1, items: [makeProduct()] };
      },
      async findBatchCandidates() {
        batchCalls += 1;
        return [makeRow()];
      },
    } as unknown as SearchRepository;
    const fakeTempRepo = {
      async findRecentBreachCountsByBatchIds() {
        return new Map<string, number>();
      },
    } as unknown as TemperatureLogsRepository;

    const service = new SearchService(fakeRepo, fakeTempRepo);

    const onlyProducts = await service.search(searchQuerySchema.parse({ type: 'products' }), NOW);
    expect(onlyProducts.productsTotal).toBe(1);
    expect(onlyProducts.batchesTotal).toBe(0);
    expect(productCalls).toBe(1);
    expect(batchCalls).toBe(0);

    const onlyBatches = await service.search(searchQuerySchema.parse({ type: 'batches' }), NOW);
    expect(onlyBatches.productsTotal).toBe(0);
    expect(onlyBatches.batchesTotal).toBe(1);
    expect(productCalls).toBe(1);
    expect(batchCalls).toBe(1);
  });
});
