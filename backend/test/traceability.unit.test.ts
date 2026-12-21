import { describe, expect, test } from 'bun:test';
import {
  buildTraceabilityResponse,
  MAX_TRACEABILITY_DEPTH,
  TraceabilityError,
  type TraceabilityRow,
} from '../src/batches/batches.util';
import type { Batch } from '../src/db/schema';

const NOW = new Date('2026-12-21T00:00:00.000Z');
const HARVESTED_AT = new Date('2026-12-19T08:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-23T08:00:00.000Z');
const ORIGIN_BATCH_ID = '20000000-0000-4000-8000-000000000001';
const CHILD_BATCH_ID = '20000000-0000-4000-8000-000000000002';
const GRANDCHILD_BATCH_ID = '20000000-0000-4000-8000-000000000003';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';

function makeRow(
  id: string,
  sourceBatchId: string | null,
  ownerId: string,
  ownerName: string,
  ownerRole: 'FARMER' | 'DISTRIBUTOR' | 'CUSTOMER',
  overrides: Partial<Batch> = {},
): TraceabilityRow {
  const batch: Batch = {
    id,
    productId: PRODUCT_ID,
    ownerId,
    sourceBatchId,
    lga: ownerRole === 'FARMER' ? 'Uyo' : 'Eket',
    unit: 'basket',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: HARVESTED_AT,
    expiresAt: EXPIRES_AT,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
  return {
    batch,
    ownerName,
    ownerRole,
    productName: 'Cocoyam',
    productLocalName: 'Ede',
  };
}

function captureTraceabilityError(fn: () => unknown): TraceabilityError {
  try {
    fn();
  } catch (error) {
    if (error instanceof TraceabilityError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected a TraceabilityError');
}

describe('buildTraceabilityResponse', () => {
  const originRow = makeRow(
    ORIGIN_BATCH_ID,
    null,
    'seed-user-farmer-uyo',
    'Emmanuel Akpan',
    'FARMER',
  );
  const childRow = makeRow(
    CHILD_BATCH_ID,
    ORIGIN_BATCH_ID,
    'seed-user-distributor-eket',
    'Idongesit Effiong',
    'DISTRIBUTOR',
  );
  const grandchildRow = makeRow(
    GRANDCHILD_BATCH_ID,
    CHILD_BATCH_ID,
    'seed-user-distributor-abak',
    'Mercy Bassey',
    'DISTRIBUTOR',
    { unitPriceKobo: 300_000 },
  );

  test('reverses the fetched chain so origin comes first and reports the origin farmer', () => {
    const response = buildTraceabilityResponse([grandchildRow, childRow, originRow]);

    expect(response.batchId).toBe(GRANDCHILD_BATCH_ID);
    expect(response.productId).toBe(PRODUCT_ID);
    expect(response.productName).toBe('Cocoyam');
    expect(response.productLocalName).toBe('Ede');
    expect(response.originBatchId).toBe(ORIGIN_BATCH_ID);
    expect(response.originFarmerId).toBe('seed-user-farmer-uyo');
    expect(response.originFarmerName).toBe('Emmanuel Akpan');
    expect(response.originLga).toBe('Uyo');
    expect(response.harvestedAt).toEqual(HARVESTED_AT);
    expect(response.expiresAt).toEqual(EXPIRES_AT);
    expect(response.shelfLifePreserved).toBe(true);
    expect(response.chain.map((step) => step.batchId)).toEqual([
      ORIGIN_BATCH_ID,
      CHILD_BATCH_ID,
      GRANDCHILD_BATCH_ID,
    ]);
    expect(response.chain.map((step) => step.ownerRole)).toEqual([
      'FARMER',
      'DISTRIBUTOR',
      'DISTRIBUTOR',
    ]);
    expect(response.chain[0]?.sourceBatchId).toBeNull();
    expect(response.chain[2]?.sourceBatchId).toBe(CHILD_BATCH_ID);
    expect(response.chain[2]?.unitPrice).toBe(3000);
    expect(response.chain[1]?.lga).toBe('Eket');
  });

  test('works for an originating batch with no source', () => {
    const response = buildTraceabilityResponse([originRow]);
    expect(response.chain).toHaveLength(1);
    expect(response.originBatchId).toBe(ORIGIN_BATCH_ID);
    expect(response.shelfLifePreserved).toBe(true);
  });

  test('flags shelfLifePreserved=false when a hop reset harvestedAt or expiresAt', () => {
    const resetChild = makeRow(
      CHILD_BATCH_ID,
      ORIGIN_BATCH_ID,
      'seed-user-distributor-eket',
      'Idongesit Effiong',
      'DISTRIBUTOR',
      { expiresAt: new Date(EXPIRES_AT.getTime() + 24 * 3_600_000) },
    );

    const response = buildTraceabilityResponse([resetChild, originRow]);
    expect(response.shelfLifePreserved).toBe(false);
    expect(response.expiresAt).toEqual(EXPIRES_AT);
    expect(response.chain[1]?.expiresAt.getTime()).toBeGreaterThan(EXPIRES_AT.getTime());
  });

  test('throws BATCH_NOT_FOUND for an empty chain', () => {
    const error = captureTraceabilityError(() => buildTraceabilityResponse([]));
    expect(error.code).toBe('BATCH_NOT_FOUND');
  });

  test('throws BROKEN_CHAIN for non-contiguous rows', () => {
    const orphan = makeRow(
      CHILD_BATCH_ID,
      '20000000-0000-4000-8000-000000000999',
      'seed-user-distributor-eket',
      'Idongesit Effiong',
      'DISTRIBUTOR',
    );
    const error = captureTraceabilityError(() => buildTraceabilityResponse([orphan, originRow]));
    expect(error.code).toBe('BROKEN_CHAIN');
    expect(error.message).toContain('not contiguous');
  });

  test('throws BROKEN_CHAIN when the chain never reaches a root batch', () => {
    const notRoot = makeRow(
      ORIGIN_BATCH_ID,
      '20000000-0000-4000-8000-000000000999',
      'seed-user-farmer-uyo',
      'Emmanuel Akpan',
      'FARMER',
    );
    const error = captureTraceabilityError(() => buildTraceabilityResponse([notRoot]));
    expect(error.code).toBe('BROKEN_CHAIN');
    expect(error.message).toContain('originating batch');
  });

  test('throws BROKEN_CHAIN when products differ across hops', () => {
    const wrongProduct = makeRow(
      CHILD_BATCH_ID,
      ORIGIN_BATCH_ID,
      'seed-user-distributor-eket',
      'Idongesit Effiong',
      'DISTRIBUTOR',
      { productId: '10000000-0000-4000-8000-000000000099' },
    );
    const error = captureTraceabilityError(() =>
      buildTraceabilityResponse([wrongProduct, originRow]),
    );
    expect(error.code).toBe('BROKEN_CHAIN');
    expect(error.message).toContain('different products');
  });

  test('throws BROKEN_CHAIN when the chain exceeds the maximum depth', () => {
    const rows: TraceabilityRow[] = [];
    for (let index = 0; index < MAX_TRACEABILITY_DEPTH + 1; index += 1) {
      rows.push(
        makeRow(
          `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          null,
          'seed-user-farmer-uyo',
          'Emmanuel Akpan',
          'FARMER',
        ),
      );
    }

    const error = captureTraceabilityError(() => buildTraceabilityResponse(rows));
    expect(error.code).toBe('BROKEN_CHAIN');
    expect(error.message).toContain('maximum depth');
  });
});
