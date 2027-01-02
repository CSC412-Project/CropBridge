import {
  computeBatchFreshness,
  type DispatchPriority,
  type FreshnessStatus,
  type FreshnessThresholds,
  type SpoilageRisk,
} from '../batches/freshness.util';
import { CURRENCY, koboToNgn, type CurrencyCode } from '../common/currency';
import type { Batch, CartItem, UserRole } from '../db/schema';
import type { OrderResponse as OrderApiResponse } from '../orders/orders.util';

export type StorageCondition = 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';

export interface CartPreviewProduct {
  id: string;
  name: string;
  localName: string | null;
  category: string;
  imageUrl: string | null;
}

export interface CartPreviewDistributor {
  id: string;
  name: string;
  lga: string;
  role: UserRole;
  isSuspended: boolean | null;
  businessName: string | null;
  verificationStatus: string | null;
  storageCapacity: string | null;
}

export interface CartPreviewRow {
  cartItem: CartItem;
  batch: Batch;
  product: CartPreviewProduct;
  distributor: CartPreviewDistributor;
}

export interface CartItemFlags {
  expired: boolean;
  flagged: boolean;
  unverifiedDistributor: boolean;
  outOfStock: boolean;
  insufficientStock: boolean;
}

export type CartIssueCode =
  'EXPIRED' | 'FLAGGED' | 'UNVERIFIED_DISTRIBUTOR' | 'OUT_OF_STOCK' | 'INSUFFICIENT_STOCK';

export interface CartItemResponse {
  id: string;
  batchId: string;
  productId: string;
  productName: string;
  productLocalName: string | null;
  productCategory: string;
  productImageUrl: string | null;
  distributorId: string;
  distributorName: string;
  businessName: string;
  lga: string;
  unit: string;
  quantity: number;
  quantityAvailable: number;
  unitPriceKobo: number;
  unitPrice: number;
  effectiveUnitPriceKobo: number;
  effectiveUnitPrice: number;
  discountPercent: number;
  hoursLeft: number;
  freshnessStatus: FreshnessStatus;
  freshnessScore: number;
  spoilageRisk: SpoilageRisk;
  dispatchPriority: DispatchPriority;
  isBuyable: boolean;
  isValid: boolean;
  lineTotalKobo: number;
  lineTotal: number;
  currency: CurrencyCode;
  harvestedAt: Date;
  expiresAt: Date;
  flags: CartItemFlags;
  issues: CartIssueCode[];
}

export interface CartDistributorGroup {
  distributorId: string;
  distributorName: string;
  businessName: string;
  lga: string;
  verificationStatus: string | null;
  isVerified: boolean;
  items: CartItemResponse[];
  itemCount: number;
  totalQuantity: number;
  subtotalKobo: number;
  subtotal: number;
  currency: CurrencyCode;
  canCheckout: boolean;
}

export interface CartPreviewResponse {
  items: CartItemResponse[];
  groups: CartDistributorGroup[];
  itemCount: number;
  totalQuantity: number;
  subtotalKobo: number;
  subtotal: number;
  currency: CurrencyCode;
  hasIssues: boolean;
  canCheckout: boolean;
}

export interface BuildCartPreviewOptions {
  now?: Date;
  thresholds?: Partial<FreshnessThresholds>;
  requireVerifiedDistributor?: boolean;
}

export interface CartCheckoutResponse {
  orders: OrderApiResponse[];
  orderCount: number;
  totalAmountKobo: number;
  totalAmount: number;
  currency: CurrencyCode;
  clearedItemCount: number;
}

function normalizeStorageNeeds(value: string | null | undefined): StorageCondition {
  return value === 'COOL_ROOM' || value === 'CHILLED' ? value : 'AMBIENT';
}

function normalizeActualStorage(value: string | null | undefined): StorageCondition | null {
  return value === 'COOL_ROOM' || value === 'CHILLED' || value === 'AMBIENT' ? value : null;
}

function buildCartItemResponse(
  row: CartPreviewRow,
  now: Date,
  thresholds: Partial<FreshnessThresholds>,
  requireVerifiedDistributor: boolean,
): CartItemResponse {
  const { cartItem, batch, product, distributor } = row;
  const freshness = computeBatchFreshness(
    {
      unitPriceKobo: batch.unitPriceKobo,
      expiresAt: batch.expiresAt,
      quantityAvailable: batch.quantityAvailable,
      storageNeeds: normalizeStorageNeeds(batch.storageNeeds),
      actualStorage: normalizeActualStorage(batch.actualStorage),
    },
    now,
    thresholds,
  );

  const expired = freshness.freshnessStatus === 'EXPIRED' || freshness.hoursLeft <= 0;
  const flagged = Boolean(batch.isFlagged);
  const distributorInvalid = distributor.role !== 'DISTRIBUTOR' || Boolean(distributor.isSuspended);
  const unverifiedDistributor =
    distributorInvalid ||
    (requireVerifiedDistributor && distributor.verificationStatus !== 'VERIFIED');
  const outOfStock = batch.quantityAvailable <= 0;
  const insufficientStock = cartItem.quantity > batch.quantityAvailable;

  const issues: CartIssueCode[] = [];
  if (expired) issues.push('EXPIRED');
  if (flagged) issues.push('FLAGGED');
  if (unverifiedDistributor) issues.push('UNVERIFIED_DISTRIBUTOR');
  if (outOfStock) issues.push('OUT_OF_STOCK');
  if (insufficientStock) issues.push('INSUFFICIENT_STOCK');

  const isValid = issues.length === 0;
  const isBuyable = freshness.isBuyable && isValid;
  const lineTotalKobo = freshness.effectiveUnitPriceKobo * cartItem.quantity;

  return {
    id: cartItem.id,
    batchId: batch.id,
    productId: product.id,
    productName: product.name,
    productLocalName: product.localName,
    productCategory: product.category,
    productImageUrl: product.imageUrl,
    distributorId: distributor.id,
    distributorName: distributor.name,
    businessName: distributor.businessName ?? distributor.name,
    lga: batch.lga,
    unit: batch.unit,
    quantity: cartItem.quantity,
    quantityAvailable: batch.quantityAvailable,
    unitPriceKobo: freshness.unitPriceKobo,
    unitPrice: freshness.unitPrice,
    effectiveUnitPriceKobo: freshness.effectiveUnitPriceKobo,
    effectiveUnitPrice: freshness.effectiveUnitPrice,
    discountPercent: freshness.discountPercent,
    hoursLeft: freshness.hoursLeft,
    freshnessStatus: freshness.freshnessStatus,
    freshnessScore: freshness.freshnessScore,
    spoilageRisk: freshness.spoilageRisk,
    dispatchPriority: freshness.dispatchPriority,
    isBuyable,
    isValid,
    lineTotalKobo,
    lineTotal: koboToNgn(lineTotalKobo),
    currency: CURRENCY,
    harvestedAt: batch.harvestedAt,
    expiresAt: batch.expiresAt,
    flags: {
      expired,
      flagged,
      unverifiedDistributor,
      outOfStock,
      insufficientStock,
    },
    issues,
  };
}

/**
 * Pure cart preview builder: recomputes freshness, markdown pricing and
 * buyability on read, flags unavailable lines, and groups the cart by
 * distributor with NGN subtotals. Zero IO.
 */
export function buildCartPreview(
  rows: readonly CartPreviewRow[],
  options: BuildCartPreviewOptions = {},
): CartPreviewResponse {
  const now = options.now ?? new Date();
  const thresholds = options.thresholds ?? {};
  const requireVerifiedDistributor = options.requireVerifiedDistributor ?? true;

  const items: CartItemResponse[] = [];
  const distributorMeta = new Map<string, CartPreviewDistributor>();

  for (const row of rows) {
    const response = buildCartItemResponse(row, now, thresholds, requireVerifiedDistributor);
    items.push(response);
    if (!distributorMeta.has(row.distributor.id)) {
      distributorMeta.set(row.distributor.id, row.distributor);
    }
  }

  const groupsById = new Map<string, CartDistributorGroup>();
  for (const item of items) {
    let group = groupsById.get(item.distributorId);
    if (!group) {
      const meta = distributorMeta.get(item.distributorId);
      group = {
        distributorId: item.distributorId,
        distributorName: item.distributorName,
        businessName: item.businessName,
        lga: item.lga,
        verificationStatus: meta?.verificationStatus ?? null,
        isVerified: meta?.verificationStatus === 'VERIFIED',
        items: [],
        itemCount: 0,
        totalQuantity: 0,
        subtotalKobo: 0,
        subtotal: 0,
        currency: CURRENCY,
        canCheckout: true,
      };
      groupsById.set(item.distributorId, group);
    }
    group.items.push(item);
  }

  const groups = [...groupsById.values()];
  for (const group of groups) {
    group.itemCount = group.items.length;
    group.totalQuantity = group.items.reduce((sum, item) => sum + item.quantity, 0);
    group.subtotalKobo = group.items.reduce(
      (sum, item) => sum + (item.isValid ? item.lineTotalKobo : 0),
      0,
    );
    group.subtotal = koboToNgn(group.subtotalKobo);
    group.canCheckout = group.items.length > 0 && group.items.every((item) => item.isValid);
  }

  const subtotalKobo = items.reduce(
    (sum, item) => sum + (item.isValid ? item.lineTotalKobo : 0),
    0,
  );
  const hasIssues = items.some((item) => !item.isValid);

  return {
    items,
    groups,
    itemCount: items.length,
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotalKobo,
    subtotal: koboToNgn(subtotalKobo),
    currency: CURRENCY,
    hasIssues,
    canCheckout: items.length > 0 && !hasIssues,
  };
}
