import { describe, expect, test } from 'bun:test';
import { getTableColumns } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { closeDatabase, createDatabase, resolveDatabaseUrl } from '../src/db';
import {
  account,
  auditLogs,
  batchTemperatureLogs,
  batches,
  cartItems,
  farmerProfiles,
  orderItems,
  orders,
  orderStatusEvents,
  paymentMethodEnum,
  orderStatusEnum,
  orderTypeEnum,
  products,
  quotes,
  session,
  user,
  userRoleEnum,
  verification,
} from '../src/db/schema';

/** `withTimezone` exists at runtime on Drizzle timestamp columns but is not on the generic column type. */
function hasTimezone(column: object): boolean {
  return 'withTimezone' in column && column.withTimezone === true;
}

describe('Drizzle schema tables', () => {
  test('defines all 10 Better Auth, audit and domain tables', () => {
    const names = [
      user,
      session,
      account,
      verification,
      auditLogs,
      products,
      batches,
      orders,
      orderItems,
      farmerProfiles,
    ].map((table) => getTableConfig(table).name);

    expect(names).toEqual([
      'user',
      'session',
      'account',
      'verification',
      'audit_logs',
      'products',
      'batches',
      'orders',
      'order_items',
      'farmer_profiles',
    ]);
  });

  test('batch temperature logs store manual readings with breach flags and FKs', () => {
    const columns = getTableColumns(batchTemperatureLogs);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.batchId.columnType).toBe('PgUUID');
    expect(columns.recordedBy.columnType).toBe('PgText');
    expect(columns.recordedTempC.columnType).toBe('PgNumericNumber');
    expect(columns.storageCondition.notNull).toBe(true);
    expect(columns.temperatureBreach.notNull).toBe(true);
    expect(columns.temperatureBreach.hasDefault).toBe(true);
    expect(columns.note.notNull).toBe(false);
    expect(hasTimezone(columns.recordedAt)).toBe(true);
    expect(hasTimezone(columns.createdAt)).toBe(true);

    const config = getTableConfig(batchTemperatureLogs);
    expect(config.name).toBe('batch_temperature_logs');
    expect(config.foreignKeys).toHaveLength(2);
    expect(config.checks.map((constraint) => constraint.name)).toEqual([
      'batch_temperature_logs_storage_condition_valid',
    ]);
    expect(getTableConfig(products).name).toBe('products');
    const productColumns = getTableColumns(products);
    expect(productColumns.safeTempMinC.columnType).toBe('PgNumericNumber');
    expect(productColumns.safeTempMinC.notNull).toBe(false);
    expect(productColumns.safeTempMaxC.columnType).toBe('PgNumericNumber');
    expect(productColumns.safeTempMaxC.notNull).toBe(false);
  });

  test('cart items persist one positive line per user and batch with FKs and unique index', () => {
    const columns = getTableColumns(cartItems);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.id.hasDefault).toBe(true);
    expect(columns.userId.columnType).toBe('PgText');
    expect(columns.userId.notNull).toBe(true);
    expect(columns.batchId.columnType).toBe('PgUUID');
    expect(columns.batchId.notNull).toBe(true);
    expect(columns.quantity.columnType).toBe('PgInteger');
    expect(columns.quantity.notNull).toBe(true);
    expect(hasTimezone(columns.createdAt)).toBe(true);
    expect(hasTimezone(columns.updatedAt)).toBe(true);

    const config = getTableConfig(cartItems);
    expect(config.name).toBe('cart_items');
    expect(config.foreignKeys).toHaveLength(2);
    expect(config.checks.map((constraint) => constraint.name)).toEqual([
      'cart_items_quantity_positive',
    ]);
    expect(config.indexes.map((constraint) => constraint.config.name).sort()).toEqual([
      'cart_items_batch_id_idx',
      'cart_items_user_batch_unique',
      'cart_items_user_id_idx',
    ]);
    const uniqueIndex = config.indexes.find(
      (constraint) => constraint.config.name === 'cart_items_user_batch_unique',
    );
    expect(uniqueIndex?.config.unique).toBe(true);
  });

  test('farmer profiles track onboarding and verification with typed storage fields', () => {
    const columns = getTableColumns(farmerProfiles);
    expect(columns.userId.primary).toBe(true);
    expect(columns.farmName.notNull).toBe(true);
    expect(columns.storageAvailable.columnType).toBe('PgEnumColumn');
    expect(columns.primaryCrops.columnType).toBe('PgJsonb');
    expect(columns.verificationStatus.hasDefault).toBe(true);
    expect(columns.onboardingCompleted.hasDefault).toBe(true);
    expect(getTableConfig(farmerProfiles).foreignKeys).toHaveLength(2);
  });

  test('audit logs are append-only records with nullable actor and JSON metadata', () => {
    const columns = getTableColumns(auditLogs);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.actorId.notNull).toBe(false);
    expect(columns.actorRole.notNull).toBe(false);
    expect(columns.action.notNull).toBe(true);
    expect(columns.entityType.notNull).toBe(true);
    expect(columns.entityId.notNull).toBe(true);
    expect(columns.metadata.columnType).toBe('PgJsonb');
    expect(columns.metadata.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(hasTimezone(columns.createdAt)).toBe(true);
    expect(getTableConfig(auditLogs).foreignKeys).toHaveLength(1);
  });

  test('user table has Better Auth string ID plus role and lga extensions', () => {
    const columns = getTableColumns(user);
    expect(columns.id.primary).toBe(true);
    expect(columns.id.columnType).toBe('PgText');
    expect(columns.email.notNull).toBe(true);
    expect(columns.email.isUnique).toBe(true);
    expect(columns.emailVerified.notNull).toBe(true);
    expect(columns.role.notNull).toBe(true);
    expect(columns.role.hasDefault).toBe(true);
    expect(columns.role.columnType).toBe('PgEnumColumn');
    expect(columns.lga.notNull).toBe(true);
    expect(columns.isSuspended.notNull).toBe(true);
    expect(columns.isSuspended.hasDefault).toBe(true);
    expect(userRoleEnum.enumValues).toEqual(['FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN']);
  });

  test('Better Auth auxiliary tables use string IDs and timestamptz columns', () => {
    const sessionColumns = getTableColumns(session);
    expect(sessionColumns.id.columnType).toBe('PgText');
    expect(sessionColumns.token.isUnique).toBe(true);
    expect(sessionColumns.expiresAt.columnType).toBe('PgTimestamp');
    expect(hasTimezone(sessionColumns.expiresAt)).toBe(true);

    const accountColumns = getTableColumns(account);
    expect(accountColumns.id.columnType).toBe('PgText');
    expect(accountColumns.password.notNull).toBe(false);

    const verificationColumns = getTableColumns(verification);
    expect(verificationColumns.id.columnType).toBe('PgText');
    expect(verificationColumns.expiresAt.notNull).toBe(true);
  });

  test('products table has heritage fields and UUID primary key', () => {
    const columns = getTableColumns(products);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.id.hasDefault).toBe(true);
    expect(columns.localName.name).toBe('local_name');
    expect(columns.isHeritage.notNull).toBe(true);
    expect(columns.isHeritage.hasDefault).toBe(true);
    expect(columns.story.notNull).toBe(false);
    expect(columns.prepGuide.name).toBe('prep_guide');
    expect(columns.storageTips.name).toBe('storage_tips');
    expect(columns.defaultShelfLifeHours.name).toBe('default_shelf_life_hours');
    expect(columns.defaultShelfLifeHours.notNull).toBe(true);
    expect(columns.createdAt.columnType).toBe('PgTimestamp');
    expect(hasTimezone(columns.createdAt)).toBe(true);

    const productConfig = getTableConfig(products);
    expect(productConfig.indexes.map((idx) => idx.config.name).sort()).toEqual([
      'products_category_idx',
      'products_is_heritage_idx',
      'products_search_fts_idx',
    ]);
    const ftsIndex = productConfig.indexes.find(
      (idx) => idx.config.name === 'products_search_fts_idx',
    );
    expect(ftsIndex?.config.method).toBe('gin');

    const quotesConfig = getTableConfig(quotes);
    expect(quotesConfig.indexes.map((idx) => idx.config.name)).toEqual([
      'quotes_status_distributor_farmer_idx',
    ]);
  });

  test('batches table has UUIDs, kobo pricing, timestamps, and self-referencing FK', () => {
    const columns = getTableColumns(batches);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.productId.columnType).toBe('PgUUID');
    expect(columns.ownerId.columnType).toBe('PgText');
    expect(columns.sourceBatchId.columnType).toBe('PgUUID');
    expect(columns.sourceBatchId.notNull).toBe(false);
    expect(columns.quantityAvailable.notNull).toBe(true);
    expect(columns.unitPriceKobo.notNull).toBe(true);
    expect(hasTimezone(columns.harvestedAt)).toBe(true);
    expect(hasTimezone(columns.expiresAt)).toBe(true);

    const config = getTableConfig(batches);
    expect(config.foreignKeys).toHaveLength(3);
    const selfFk = config.foreignKeys.find((fk) => fk.reference().foreignTable === batches);
    expect(selfFk).toBeDefined();
    expect(selfFk?.reference().columns.map((column) => column.name)).toEqual(['source_batch_id']);
    expect(selfFk?.reference().foreignColumns.map((column) => column.name)).toEqual(['id']);
    expect(config.checks.map((constraint) => constraint.name).sort()).toEqual([
      'batches_expires_after_harvested',
      'batches_quantity_available_non_negative',
      'batches_unit_price_kobo_positive',
    ]);
    expect(config.indexes.map((idx) => idx.config.name).sort()).toEqual([
      'batches_expires_at_idx',
      'batches_expires_lga_product_owner_idx',
      'batches_is_flagged_idx',
      'batches_owner_id_idx',
      'batches_product_id_idx',
      'batches_source_batch_id_idx',
    ]);
  });

  test('order status events store append-only timeline rows with FKs and indexes', () => {
    const columns = getTableColumns(orderStatusEvents);
    expect(columns.id.columnType).toBe('PgUUID');
    expect(columns.id.hasDefault).toBe(true);
    expect(columns.orderId.columnType).toBe('PgUUID');
    expect(columns.orderId.notNull).toBe(true);
    expect(columns.fromStatus.columnType).toBe('PgEnumColumn');
    expect(columns.fromStatus.notNull).toBe(false);
    expect(columns.toStatus.columnType).toBe('PgEnumColumn');
    expect(columns.toStatus.notNull).toBe(true);
    expect(columns.actorId.columnType).toBe('PgText');
    expect(columns.actorId.notNull).toBe(true);
    expect(columns.actorRole.columnType).toBe('PgEnumColumn');
    expect(columns.actorRole.notNull).toBe(true);
    expect(columns.note.columnType).toBe('PgText');
    expect(columns.note.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(hasTimezone(columns.createdAt)).toBe(true);

    const config = getTableConfig(orderStatusEvents);
    expect(config.name).toBe('order_status_events');
    expect(config.foreignKeys).toHaveLength(2);
    expect(config.indexes.map((constraint) => constraint.config.name).sort()).toEqual([
      'order_status_events_actor_id_idx',
      'order_status_events_order_created_idx',
    ]);
  });

  test('orders and order_items use UUIDs, NGN currency, enums, and FKs', () => {
    const orderColumns = getTableColumns(orders);
    expect(orderColumns.id.columnType).toBe('PgUUID');
    expect(orderColumns.buyerId.columnType).toBe('PgText');
    expect(orderColumns.sellerId.columnType).toBe('PgText');
    expect(orderColumns.currency.notNull).toBe(true);
    expect(orderColumns.currency.hasDefault).toBe(true);
    expect(orderColumns.totalAmountKobo.notNull).toBe(true);
    expect(orderColumns.paymentMethod.notNull).toBe(false);

    expect(orderTypeEnum.enumValues).toEqual(['WHOLESALE', 'RETAIL']);
    expect(orderStatusEnum.enumValues).toEqual(['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED']);
    expect(paymentMethodEnum.enumValues).toEqual(['PAY_ON_DELIVERY', 'MOCK_PAID']);

    const orderConfig = getTableConfig(orders);
    expect(orderConfig.foreignKeys).toHaveLength(2);
    for (const fk of orderConfig.foreignKeys) {
      expect(fk.reference().foreignTable).toBe(user);
      expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(['id']);
    }
    expect(orderConfig.checks.map((constraint) => constraint.name).sort()).toEqual([
      'orders_currency_ngn',
      'orders_total_amount_kobo_non_negative',
    ]);
    expect(orderConfig.indexes.map((idx) => idx.config.name).sort()).toEqual([
      'orders_buyer_id_idx',
      'orders_buyer_seller_status_type_created_idx',
      'orders_seller_id_idx',
      'orders_status_idx',
    ]);

    const itemColumns = getTableColumns(orderItems);
    expect(itemColumns.id.columnType).toBe('PgUUID');
    expect(itemColumns.orderId.columnType).toBe('PgUUID');
    expect(itemColumns.batchId.columnType).toBe('PgUUID');
    expect(itemColumns.quantity.notNull).toBe(true);
    expect(itemColumns.unitPriceAtPurchaseKobo.notNull).toBe(true);
    expect(itemColumns.discountPercentApplied.notNull).toBe(true);
    expect(itemColumns.discountPercentApplied.hasDefault).toBe(true);

    const itemConfig = getTableConfig(orderItems);
    expect(itemConfig.foreignKeys).toHaveLength(2);
    expect(itemConfig.checks).toHaveLength(3);
  });
});

describe('Database connection helpers', () => {
  test('resolveDatabaseUrl validates and trims DATABASE_URL', () => {
    expect(
      resolveDatabaseUrl({ DATABASE_URL: '  postgresql://postgres:postgres@localhost:5432/db  ' }),
    ).toBe('postgresql://postgres:postgres@localhost:5432/db');
    expect(resolveDatabaseUrl({ DATABASE_URL: 'postgres://localhost/db' })).toBe(
      'postgres://localhost/db',
    );
  });

  test('resolveDatabaseUrl rejects missing or non-PostgreSQL URLs', () => {
    for (const env of [
      {} as Record<string, string>,
      { DATABASE_URL: '' },
      { DATABASE_URL: '   ' },
      { DATABASE_URL: 'mysql://localhost/db' },
      { DATABASE_URL: 'http://localhost:5432/db' },
      { DATABASE_URL: 'not-a-url' },
    ]) {
      expect(() => resolveDatabaseUrl(env)).toThrow(/Invalid database configuration/);
    }
  });

  test('createDatabase returns a Drizzle instance and pg Pool without connecting eagerly', async () => {
    const { db, pool } = createDatabase('postgresql://user:pass@localhost:5432/cropbridge');
    expect(typeof db.select).toBe('function');
    expect(pool.options.connectionString).toBe('postgresql://user:pass@localhost:5432/cropbridge');
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });

  test('closeDatabase is safe when no shared pool was created', async () => {
    await closeDatabase();
  });
});
