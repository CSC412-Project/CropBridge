import { describe, expect, test } from 'bun:test';
import {
  addCartItemSchema,
  checkoutCartSchema,
  updateCartItemSchema,
} from '../src/cart/cart.schemas';
import {
  buildCartPreview,
  type CartPreviewDistributor,
  type CartPreviewRow,
} from '../src/cart/cart.util';
import type { Batch, CartItem } from '../src/db/schema';

const NOW = new Date('2026-12-21T00:00:00.000Z');
const HOUR = 3_600_000;
const THRESHOLDS = { expiringSoonHours: 48, expiringDiscountPercent: 20 };

const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const OTHER_DISTRIBUTOR_ID = 'seed-user-distributor-uyo';

function makeCartItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    userId: 'seed-user-customer-abak',
    batchId: '20000000-0000-4000-8000-000000000001',
    quantity: 2,
    createdAt: new Date(NOW.getTime() - HOUR),
    updatedAt: new Date(NOW.getTime() - HOUR),
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Batch> = {}): Batch {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    productId: PRODUCT_ID,
    ownerId: DISTRIBUTOR_ID,
    sourceBatchId: null,
    lga: 'Eket',
    unit: 'bundle',
    quantityAvailable: 10,
    unitPriceKobo: 250_000,
    harvestedAt: new Date(NOW.getTime() - 36 * HOUR),
    expiresAt: new Date(NOW.getTime() + 12 * HOUR),
    createdAt: new Date(NOW.getTime() - 36 * HOUR),
    updatedAt: new Date(NOW.getTime() - 36 * HOUR),
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'AMBIENT',
    actualStorage: null,
    pickupWindowStart: null,
    pickupWindowEnd: null,
    ...overrides,
  };
}

function makeDistributor(overrides: Partial<CartPreviewDistributor> = {}): CartPreviewDistributor {
  return {
    id: DISTRIBUTOR_ID,
    name: 'Idongesit Effiong',
    lga: 'Eket',
    role: 'DISTRIBUTOR',
    isSuspended: false,
    businessName: 'Eket Fresh Depot',
    verificationStatus: 'VERIFIED',
    storageCapacity: 'COOL_ROOM',
    ...overrides,
  };
}

function makeRow(overrides: Partial<CartPreviewRow> = {}): CartPreviewRow {
  return {
    cartItem: makeCartItem(),
    batch: makeBatch(),
    product: {
      id: PRODUCT_ID,
      name: 'Afang',
      localName: 'Afang',
      category: 'Leafy Vegetables',
      imageUrl: '/images/products/afang.jpg',
    },
    distributor: makeDistributor(),
    ...overrides,
  };
}

describe('buildCartPreview', () => {
  test('recomputes freshness, markdown pricing and NGN subtotal on read', () => {
    const preview = buildCartPreview([makeRow()], {
      now: NOW,
      thresholds: THRESHOLDS,
    });

    expect(preview.currency).toBe('NGN');
    expect(preview.itemCount).toBe(1);
    expect(preview.totalQuantity).toBe(2);
    expect(preview.hasIssues).toBe(false);
    expect(preview.canCheckout).toBe(true);

    const item = preview.items[0];
    expect(item.hoursLeft).toBe(12);
    expect(item.freshnessStatus).toBe('EXPIRING_SOON');
    expect(item.discountPercent).toBe(20);
    expect(item.unitPriceKobo).toBe(250_000);
    expect(item.unitPrice).toBe(2500);
    expect(item.effectiveUnitPriceKobo).toBe(200_000);
    expect(item.effectiveUnitPrice).toBe(2000);
    expect(item.lineTotalKobo).toBe(400_000);
    expect(item.lineTotal).toBe(4000);
    expect(item.isBuyable).toBe(true);
    expect(item.isValid).toBe(true);
    expect(item.flags).toEqual({
      expired: false,
      flagged: false,
      unverifiedDistributor: false,
      outOfStock: false,
      insufficientStock: false,
    });
    expect(item.issues).toEqual([]);

    expect(preview.subtotalKobo).toBe(400_000);
    expect(preview.subtotal).toBe(4000);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0]).toMatchObject({
      distributorId: DISTRIBUTOR_ID,
      businessName: 'Eket Fresh Depot',
      isVerified: true,
      subtotalKobo: 400_000,
      subtotal: 4000,
      currency: 'NGN',
      canCheckout: true,
    });
  });

  test('flags expired, flagged, unverified, out-of-stock and insufficient cart lines', () => {
    const preview = buildCartPreview(
      [
        makeRow({
          cartItem: makeCartItem({ id: '50000000-0000-4000-8000-000000000011' }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000011',
            expiresAt: new Date(NOW.getTime() - 5 * HOUR),
          }),
        }),
        makeRow({
          cartItem: makeCartItem({ id: '50000000-0000-4000-8000-000000000012' }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000012',
            isFlagged: true,
          }),
        }),
        makeRow({
          cartItem: makeCartItem({ id: '50000000-0000-4000-8000-000000000013' }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000013',
          }),
          distributor: makeDistributor({ verificationStatus: 'PENDING' }),
        }),
        makeRow({
          cartItem: makeCartItem({ id: '50000000-0000-4000-8000-000000000014' }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000014',
            quantityAvailable: 0,
          }),
        }),
        makeRow({
          cartItem: makeCartItem({
            id: '50000000-0000-4000-8000-000000000015',
            quantity: 5,
          }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000015',
            quantityAvailable: 2,
          }),
        }),
      ],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(preview.items).toHaveLength(5);
    expect(preview.items.every((item) => !item.isBuyable && !item.isValid)).toBe(true);
    expect(preview.items[0].flags.expired).toBe(true);
    expect(preview.items[0].issues).toContain('EXPIRED');
    expect(preview.items[1].flags.flagged).toBe(true);
    expect(preview.items[1].issues).toContain('FLAGGED');
    expect(preview.items[2].flags.unverifiedDistributor).toBe(true);
    expect(preview.items[2].issues).toContain('UNVERIFIED_DISTRIBUTOR');
    expect(preview.items[3].flags.outOfStock).toBe(true);
    expect(preview.items[3].issues).toContain('OUT_OF_STOCK');
    expect(preview.items[4].flags.insufficientStock).toBe(true);
    expect(preview.items[4].issues).toContain('INSUFFICIENT_STOCK');
    expect(preview.hasIssues).toBe(true);
    expect(preview.canCheckout).toBe(false);
    expect(preview.subtotalKobo).toBe(0);
    expect(preview.groups.every((group) => !group.canCheckout)).toBe(true);
  });

  test('groups items by distributor with per-distributor NGN subtotals', () => {
    const preview = buildCartPreview(
      [
        makeRow(),
        makeRow({
          cartItem: makeCartItem({
            id: '50000000-0000-4000-8000-000000000021',
            batchId: '20000000-0000-4000-8000-000000000021',
            quantity: 1,
          }),
          batch: makeBatch({
            id: '20000000-0000-4000-8000-000000000021',
            ownerId: OTHER_DISTRIBUTOR_ID,
            expiresAt: new Date(NOW.getTime() + 72 * HOUR),
            unitPriceKobo: 150_000,
          }),
          distributor: makeDistributor({
            id: OTHER_DISTRIBUTOR_ID,
            name: 'Uyo Farm Link',
            businessName: 'Uyo Farm Link',
            lga: 'Uyo',
          }),
        }),
      ],
      { now: NOW, thresholds: THRESHOLDS },
    );

    expect(preview.groups).toHaveLength(2);
    expect(preview.groups[0]).toMatchObject({
      distributorId: DISTRIBUTOR_ID,
      subtotalKobo: 400_000,
      subtotal: 4000,
      totalQuantity: 2,
    });
    expect(preview.groups[1]).toMatchObject({
      distributorId: OTHER_DISTRIBUTOR_ID,
      subtotalKobo: 150_000,
      subtotal: 1500,
      totalQuantity: 1,
      isVerified: true,
    });
    expect(preview.subtotalKobo).toBe(550_000);
    expect(preview.subtotal).toBe(5500);
    expect(preview.items[1].isValid).toBe(true);
    expect(preview.items[1].lineTotal).toBe(1500);
  });

  test('can skip distributor verification gating when the env toggle is off', () => {
    const preview = buildCartPreview(
      [
        makeRow({
          distributor: makeDistributor({ verificationStatus: 'PENDING' }),
        }),
      ],
      {
        now: NOW,
        thresholds: THRESHOLDS,
        requireVerifiedDistributor: false,
      },
    );

    expect(preview.items[0].flags.unverifiedDistributor).toBe(false);
    expect(preview.items[0].isValid).toBe(true);
    expect(preview.canCheckout).toBe(true);
  });

  test('still flags non-distributor or suspended owners even when verification gating is off', () => {
    const preview = buildCartPreview(
      [
        makeRow({
          distributor: makeDistributor({
            role: 'FARMER',
            verificationStatus: null,
          }),
        }),
        makeRow({
          cartItem: makeCartItem({ id: '50000000-0000-4000-8000-000000000031' }),
          batch: makeBatch({ id: '20000000-0000-4000-8000-000000000031' }),
          distributor: makeDistributor({ isSuspended: true }),
        }),
      ],
      {
        now: NOW,
        thresholds: THRESHOLDS,
        requireVerifiedDistributor: false,
      },
    );

    expect(preview.items[0].flags.unverifiedDistributor).toBe(true);
    expect(preview.items[1].flags.unverifiedDistributor).toBe(true);
    expect(preview.canCheckout).toBe(false);
  });
});

describe('cart Zod schemas', () => {
  test('accepts valid add/update item payloads and rejects bad quantities', () => {
    expect(
      addCartItemSchema.parse({
        batchId: '20000000-0000-4000-8000-000000000001',
        quantity: 2,
      }),
    ).toEqual({
      batchId: '20000000-0000-4000-8000-000000000001',
      quantity: 2,
    });
    expect(() => addCartItemSchema.parse({ batchId: 'not-a-uuid', quantity: 1 })).toThrow();
    expect(() =>
      addCartItemSchema.parse({
        batchId: '20000000-0000-4000-8000-000000000001',
        quantity: 0,
      }),
    ).toThrow();
    expect(() => updateCartItemSchema.parse({ quantity: 1.5 })).toThrow();
    expect(() => updateCartItemSchema.parse({ quantity: 2, extra: true })).toThrow();
  });

  test('validates checkout delivery LGA, payment method and optional distributor', () => {
    const parsed = checkoutCartSchema.parse({
      deliveryLga: 'Uyo',
      paymentMethod: 'MOCK_PAID',
    });
    expect(parsed).toEqual({
      deliveryLga: 'Uyo',
      paymentMethod: 'MOCK_PAID',
      acknowledgeTransitRisk: false,
    });

    expect(
      checkoutCartSchema.parse({
        deliveryLga: 'Eket',
        paymentMethod: 'PAY_ON_DELIVERY',
        distributorId: DISTRIBUTOR_ID,
      }),
    ).toMatchObject({ distributorId: DISTRIBUTOR_ID });

    expect(() =>
      checkoutCartSchema.parse({ deliveryLga: 'Lagos', paymentMethod: 'MOCK_PAID' }),
    ).toThrow();
    expect(() => checkoutCartSchema.parse({ deliveryLga: 'Uyo', paymentMethod: 'CARD' })).toThrow();
    expect(() =>
      checkoutCartSchema.parse({
        deliveryLga: 'Uyo',
        paymentMethod: 'MOCK_PAID',
        distributorId: '   ',
      }),
    ).toThrow();
  });
});
