import { AKWA_IBOM_LGAS } from '../common/lgas';
import { orderSchema } from '../orders/orders.docs';

const lgaSchema = {
  type: 'string',
  enum: [...AKWA_IBOM_LGAS],
  example: 'Uyo',
};

const cartItemFlagsSchema = {
  type: 'object',
  properties: {
    expired: { type: 'boolean', example: false },
    flagged: { type: 'boolean', example: false },
    unverifiedDistributor: { type: 'boolean', example: false },
    outOfStock: { type: 'boolean', example: false },
    insufficientStock: { type: 'boolean', example: false },
  },
  required: ['expired', 'flagged', 'unverifiedDistributor', 'outOfStock', 'insufficientStock'],
};

export const cartItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    productName: { type: 'string', example: 'Afang' },
    productLocalName: { type: 'string', nullable: true, example: 'Afang' },
    productCategory: { type: 'string', example: 'Leafy Vegetables' },
    productImageUrl: { type: 'string', nullable: true, example: '/images/products/afang.jpg' },
    distributorId: { type: 'string', example: 'seed-user-distributor-eket' },
    distributorName: { type: 'string', example: 'Idongesit Effiong' },
    businessName: { type: 'string', example: 'Eket Fresh Depot' },
    lga: lgaSchema,
    unit: { type: 'string', example: 'bundle' },
    quantity: { type: 'integer', minimum: 1, example: 2 },
    quantityAvailable: { type: 'integer', example: 10 },
    unitPriceKobo: { type: 'integer', example: 250_000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200_000 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    discountPercent: { type: 'integer', example: 20 },
    hoursLeft: { type: 'number', example: 18 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    freshnessScore: { type: 'integer', minimum: 0, maximum: 100, example: 75 },
    spoilageRisk: {
      type: 'string',
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EXPIRED'],
    },
    dispatchPriority: {
      type: 'string',
      enum: ['NORMAL', 'PRIORITY', 'URGENT', 'DO_NOT_DISPATCH'],
    },
    isBuyable: { type: 'boolean', example: true },
    isValid: { type: 'boolean', example: true },
    lineTotalKobo: { type: 'integer', example: 400_000 },
    lineTotal: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    flags: cartItemFlagsSchema,
    issues: {
      type: 'array',
      items: {
        type: 'string',
        enum: [
          'EXPIRED',
          'FLAGGED',
          'UNVERIFIED_DISTRIBUTOR',
          'OUT_OF_STOCK',
          'INSUFFICIENT_STOCK',
        ],
      },
      example: [],
    },
  },
  required: [
    'id',
    'batchId',
    'productId',
    'productName',
    'productLocalName',
    'productCategory',
    'productImageUrl',
    'distributorId',
    'distributorName',
    'businessName',
    'lga',
    'unit',
    'quantity',
    'quantityAvailable',
    'unitPriceKobo',
    'unitPrice',
    'effectiveUnitPriceKobo',
    'effectiveUnitPrice',
    'discountPercent',
    'hoursLeft',
    'freshnessStatus',
    'freshnessScore',
    'spoilageRisk',
    'dispatchPriority',
    'isBuyable',
    'isValid',
    'lineTotalKobo',
    'lineTotal',
    'currency',
    'harvestedAt',
    'expiresAt',
    'flags',
    'issues',
  ],
};

const cartDistributorGroupSchema = {
  type: 'object',
  properties: {
    distributorId: { type: 'string', example: 'seed-user-distributor-eket' },
    distributorName: { type: 'string', example: 'Idongesit Effiong' },
    businessName: { type: 'string', example: 'Eket Fresh Depot' },
    lga: lgaSchema,
    verificationStatus: {
      type: 'string',
      nullable: true,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      example: 'VERIFIED',
    },
    isVerified: { type: 'boolean', example: true },
    items: { type: 'array', items: cartItemSchema },
    itemCount: { type: 'integer', example: 1 },
    totalQuantity: { type: 'integer', example: 2 },
    subtotalKobo: { type: 'integer', example: 400_000 },
    subtotal: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    canCheckout: { type: 'boolean', example: true },
  },
  required: [
    'distributorId',
    'distributorName',
    'businessName',
    'lga',
    'verificationStatus',
    'isVerified',
    'items',
    'itemCount',
    'totalQuantity',
    'subtotalKobo',
    'subtotal',
    'currency',
    'canCheckout',
  ],
};

export const cartPreviewSchema = {
  type: 'object',
  properties: {
    items: { type: 'array', items: cartItemSchema },
    groups: { type: 'array', items: cartDistributorGroupSchema },
    itemCount: { type: 'integer', example: 1 },
    totalQuantity: { type: 'integer', example: 2 },
    subtotalKobo: { type: 'integer', example: 400_000 },
    subtotal: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    hasIssues: { type: 'boolean', example: false },
    canCheckout: { type: 'boolean', example: true },
  },
  required: [
    'items',
    'groups',
    'itemCount',
    'totalQuantity',
    'subtotalKobo',
    'subtotal',
    'currency',
    'hasIssues',
    'canCheckout',
  ],
};

export const cartCheckoutResponseSchema = {
  type: 'object',
  properties: {
    orders: { type: 'array', items: orderSchema },
    orderCount: { type: 'integer', example: 1 },
    totalAmountKobo: { type: 'integer', example: 400_000 },
    totalAmount: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    clearedItemCount: { type: 'integer', example: 1 },
  },
  required: [
    'orders',
    'orderCount',
    'totalAmountKobo',
    'totalAmount',
    'currency',
    'clearedItemCount',
  ],
};

export const addCartItemBodySchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    quantity: { type: 'integer', minimum: 1, example: 2 },
  },
  required: ['batchId', 'quantity'],
  additionalProperties: false,
};

export const updateCartItemBodySchema = {
  type: 'object',
  properties: {
    quantity: { type: 'integer', minimum: 1, example: 3 },
  },
  required: ['quantity'],
  additionalProperties: false,
};

export const checkoutCartBodySchema = {
  type: 'object',
  properties: {
    deliveryLga: lgaSchema,
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      example: 'MOCK_PAID',
    },
    distributorId: {
      type: 'string',
      description:
        'Optional distributor user id to enforce single-distributor checkout; omit to group items into one order per distributor',
      example: 'seed-user-distributor-eket',
    },
    acknowledgeTransitRisk: {
      type: 'boolean',
      description:
        'Set true to override transit shelf-life warnings for batches that would exceed shelf life after transit',
      example: false,
    },
  },
  required: ['deliveryLga', 'paymentMethod'],
  additionalProperties: false,
};
