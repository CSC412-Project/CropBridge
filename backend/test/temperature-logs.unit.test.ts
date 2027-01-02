import { describe, expect, test } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuditLog, Batch, BatchTemperatureLog, Product } from '../src/db/schema';
import type { AuditService } from '../src/audit/audit.service';
import type { BatchesRepository } from '../src/batches/batches.repository';
import type { ProductsRepository } from '../src/products/products.repository';
import {
  createTemperatureLogSchema,
  listTemperatureLogsQuerySchema,
} from '../src/batches/temperature-log.schemas';
import { TemperatureLogsService } from '../src/batches/temperature-logs.service';
import type { TemperatureLogsRepository } from '../src/batches/temperature-logs.repository';
import {
  DEFAULT_SAFE_TEMPERATURE_RANGES,
  isTemperatureBreach,
  resolveSafeTemperatureRange,
  toTemperatureLogResponse,
} from '../src/batches/temperature-logs.util';

const NOW = new Date('2027-01-02T10:00:00.000Z');
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const OWNER_ID = 'seed-user-farmer-uyo';
const OTHER_ID = 'seed-user-farmer-ikot-ekpene';
const PARTNER_ID = 'seed-user-distributor-eket';

function makeBatch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: BATCH_ID,
    productId: PRODUCT_ID,
    ownerId: OWNER_ID,
    sourceBatchId: null,
    lga: 'Uyo',
    unit: 'bundle',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: new Date('2027-01-01T10:00:00.000Z'),
    expiresAt: new Date('2027-01-05T10:00:00.000Z'),
    createdAt: NOW,
    updatedAt: NOW,
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'AMBIENT',
    actualStorage: null,
    pickupWindowStart: null,
    pickupWindowEnd: null,
    ...overrides,
  };
}

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: PRODUCT_ID,
    name: 'Afang',
    localName: 'Afang',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/afang.jpg',
    isHeritage: true,
    story: 'Story',
    prepGuide: 'Prep',
    storageTips: 'Storage',
    defaultShelfLifeHours: 48,
    nutritionalNotes: null,
    culinaryUses: null,
    peakSeasons: [],
    seasonType: 'year_round',
    sourcingNotes: null,
    imageAlt: null,
    safeTempMinC: null,
    safeTempMaxC: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeLog(overrides: Partial<BatchTemperatureLog> = {}): BatchTemperatureLog {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    batchId: BATCH_ID,
    recordedBy: OWNER_ID,
    recordedTempC: 32.5,
    storageCondition: 'AMBIENT',
    temperatureBreach: true,
    note: 'Market stall became hot',
    recordedAt: NOW,
    createdAt: NOW,
    ...overrides,
  };
}

describe('temperature log utilities', () => {
  test('uses documented fallback ranges per storage condition', () => {
    expect(DEFAULT_SAFE_TEMPERATURE_RANGES).toEqual({
      CHILLED: { minC: 0, maxC: 8 },
      COOL_ROOM: { minC: 10, maxC: 15 },
      AMBIENT: { minC: 15, maxC: 30 },
    });
    expect(resolveSafeTemperatureRange('CHILLED', null, null)).toEqual({ minC: 0, maxC: 8 });
    expect(resolveSafeTemperatureRange('COOL_ROOM')).toEqual({ minC: 10, maxC: 15 });
    expect(resolveSafeTemperatureRange('AMBIENT')).toEqual({ minC: 15, maxC: 30 });
  });

  test('prefers product-specific safe bounds and falls back per missing bound', () => {
    expect(resolveSafeTemperatureRange('CHILLED', 2, 6)).toEqual({ minC: 2, maxC: 6 });
    expect(resolveSafeTemperatureRange('CHILLED', '1.5', '5.5')).toEqual({
      minC: 1.5,
      maxC: 5.5,
    });
    expect(resolveSafeTemperatureRange('AMBIENT', 12, null)).toEqual({ minC: 12, maxC: 30 });
    expect(resolveSafeTemperatureRange('COOL_ROOM', null, 18)).toEqual({ minC: 10, maxC: 18 });
    expect(resolveSafeTemperatureRange('COOL_ROOM', 'not-a-number', 18)).toEqual({
      minC: 10,
      maxC: 18,
    });
  });

  test('flags breaches strictly outside inclusive safe bounds', () => {
    const range = { minC: 10, maxC: 15 };
    expect(isTemperatureBreach(10, range)).toBe(false);
    expect(isTemperatureBreach(15, range)).toBe(false);
    expect(isTemperatureBreach(12.5, range)).toBe(false);
    expect(isTemperatureBreach(9.99, range)).toBe(true);
    expect(isTemperatureBreach(15.01, range)).toBe(true);
    expect(() => isTemperatureBreach(Number.NaN, range)).toThrow(/finite/);
  });

  test('maps Drizzle log rows to raw JSON with numeric temperature', () => {
    const response = toTemperatureLogResponse(makeLog(), { minC: 15, maxC: 30 });
    expect(response).toEqual({
      id: '50000000-0000-4000-8000-000000000001',
      batchId: BATCH_ID,
      recordedBy: OWNER_ID,
      recordedTempC: 32.5,
      storageCondition: 'AMBIENT',
      temperatureBreach: true,
      note: 'Market stall became hot',
      recordedAt: NOW,
      createdAt: NOW,
      safeTempMinC: 15,
      safeTempMaxC: 30,
    });
  });
});

describe('temperature log Zod schemas', () => {
  test('parses valid payloads and optional timestamps/notes', () => {
    const parsed = createTemperatureLogSchema.parse({
      recordedTempC: 4.5,
      storageCondition: 'CHILLED',
      note: '  Cold room check  ',
      recordedAt: '2027-01-02T09:30:00.000Z',
    });
    expect(parsed.recordedTempC).toBe(4.5);
    expect(parsed.storageCondition).toBe('CHILLED');
    expect(parsed.note).toBe('Cold room check');
    expect(parsed.recordedAt).toEqual(new Date('2027-01-02T09:30:00.000Z'));
    expect(
      createTemperatureLogSchema.parse({ recordedTempC: 20, storageCondition: 'AMBIENT' }),
    ).toEqual({ recordedTempC: 20, storageCondition: 'AMBIENT' });
    expect(listTemperatureLogsQuerySchema.parse({})).toEqual({});
  });

  test('rejects invalid temperatures, storage conditions and extra fields', () => {
    const valid = { recordedTempC: 20, storageCondition: 'AMBIENT' };
    expect(createTemperatureLogSchema.safeParse({ ...valid, recordedTempC: 100.1 }).success).toBe(
      false,
    );
    expect(createTemperatureLogSchema.safeParse({ ...valid, recordedTempC: -50.1 }).success).toBe(
      false,
    );
    expect(
      createTemperatureLogSchema.safeParse({ ...valid, storageCondition: 'FREEZER' }).success,
    ).toBe(false);
    expect(createTemperatureLogSchema.safeParse({ ...valid, note: '   ' }).success).toBe(false);
    expect(
      createTemperatureLogSchema.safeParse({ ...valid, recordedAt: 'not-a-date' }).success,
    ).toBe(false);
    expect(createTemperatureLogSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
    expect(() => listTemperatureLogsQuerySchema.parse({ unexpected: 'x' })).toThrow();
  });
});

describe('TemperatureLogsService', () => {
  function setup(
    options: {
      batch?: Batch | null;
      product?: Product | null;
      participant?: boolean;
    } = {},
  ) {
    const batch = options.batch === null ? undefined : (options.batch ?? makeBatch());
    const product = options.product === null ? undefined : (options.product ?? makeProduct());
    const auditCalls: unknown[] = [];

    const logsRepository = {
      async insert(values: unknown) {
        return {
          ...(values as Record<string, unknown>),
          id: '50000000-0000-4000-8000-000000000001',
        } as unknown as BatchTemperatureLog;
      },
      async findByBatchId() {
        return [makeLog()];
      },
      async hasOrderParticipation() {
        return options.participant ?? false;
      },
    } as unknown as TemperatureLogsRepository;
    const batchesRepository = {
      async findById(id: string) {
        return batch && batch.id === id ? batch : undefined;
      },
    } as unknown as BatchesRepository;
    const productsRepository = {
      async findById(id: string) {
        return product && product.id === id ? product : undefined;
      },
    } as unknown as ProductsRepository;
    const auditService = {
      async log(input: unknown) {
        auditCalls.push(input);
        return input as AuditLog;
      },
    } as unknown as AuditService;

    const service = new TemperatureLogsService(
      logsRepository,
      batchesRepository,
      productsRepository,
      auditService,
    );
    return { service, auditCalls };
  }

  test('records owner reading, computes breach and audits TEMP_BREACH_LOGGED', async () => {
    const { service, auditCalls } = setup();
    const response = await service.create(
      BATCH_ID,
      { id: OWNER_ID, role: 'FARMER' },
      { recordedTempC: 32.5, storageCondition: 'AMBIENT' },
    );

    expect(response).toMatchObject({
      batchId: BATCH_ID,
      recordedBy: OWNER_ID,
      recordedTempC: 32.5,
      storageCondition: 'AMBIENT',
      temperatureBreach: true,
      safeTempMinC: 15,
      safeTempMaxC: 30,
    });
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0]).toMatchObject({
      actorId: OWNER_ID,
      actorRole: 'FARMER',
      action: 'TEMP_BREACH_LOGGED',
      entityType: 'batch',
      entityId: BATCH_ID,
      metadata: {
        recordedTempC: 32.5,
        storageCondition: 'AMBIENT',
        safeTempMinC: 15,
        safeTempMaxC: 30,
        temperatureBreach: true,
      },
    });
  });

  test('does not audit safe readings and uses product-specific bounds', async () => {
    const { service, auditCalls } = setup({
      product: makeProduct({ safeTempMinC: 2, safeTempMaxC: 6 }),
    });

    const response = await service.create(
      BATCH_ID,
      { id: OWNER_ID, role: 'FARMER' },
      { recordedTempC: 5, storageCondition: 'CHILLED', note: 'Within range' },
    );

    expect(response.temperatureBreach).toBe(false);
    expect(response.safeTempMinC).toBe(2);
    expect(response.safeTempMaxC).toBe(6);
    expect(auditCalls).toHaveLength(0);
  });

  test('allows ADMIN to record readings for any batch', async () => {
    const { service, auditCalls } = setup();
    const response = await service.create(
      BATCH_ID,
      { id: 'seed-user-admin', role: 'ADMIN' },
      { recordedTempC: 7, storageCondition: 'CHILLED' },
    );
    expect(response.temperatureBreach).toBe(false);
    expect(response.recordedBy).toBe('seed-user-admin');
    expect(auditCalls).toHaveLength(0);
  });

  test('rejects non-owner non-admin writes and missing batches', async () => {
    const { service, auditCalls } = setup();
    await expect(
      service.create(
        BATCH_ID,
        { id: OTHER_ID, role: 'FARMER' },
        { recordedTempC: 20, storageCondition: 'AMBIENT' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(auditCalls).toHaveLength(0);

    const missing = setup({ batch: null });
    await expect(
      missing.service.create(
        BATCH_ID,
        { id: OWNER_ID, role: 'FARMER' },
        { recordedTempC: 20, storageCondition: 'AMBIENT' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  test('lists logs for owner, order participants and ADMIN only', async () => {
    const { service } = setup({ participant: false });
    const ownerLogs = await service.list(BATCH_ID, { id: OWNER_ID, role: 'FARMER' });
    expect(ownerLogs).toHaveLength(1);
    expect(ownerLogs[0]?.recordedTempC).toBe(32.5);

    await expect(service.list(BATCH_ID, { id: OTHER_ID, role: 'FARMER' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const adminLogs = await service.list(BATCH_ID, { id: 'seed-user-admin', role: 'ADMIN' });
    expect(adminLogs).toHaveLength(1);

    const participantSetup = setup({ participant: true });
    const participantLogs = await participantSetup.service.list(BATCH_ID, {
      id: PARTNER_ID,
      role: 'DISTRIBUTOR',
    });
    expect(participantLogs).toHaveLength(1);

    const missing = setup({ batch: null });
    await expect(
      missing.service.list(BATCH_ID, { id: OWNER_ID, role: 'FARMER' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
