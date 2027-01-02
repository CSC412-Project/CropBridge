import { AKWA_IBOM_LGAS } from '../common/lgas';

const orderItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    batchId: { type: 'string', format: 'uuid' },
    quantity: { type: 'integer', example: 5 },
    unitPriceAtPurchaseKobo: { type: 'integer', example: 200_000 },
    unitPriceAtPurchase: { type: 'number', example: 2000 },
    discountPercentApplied: { type: 'integer', example: 20 },
    lineTotalKobo: { type: 'integer', example: 1_000_000 },
    lineTotal: { type: 'number', example: 10_000 },
  },
  required: [
    'id',
    'batchId',
    'quantity',
    'unitPriceAtPurchaseKobo',
    'unitPriceAtPurchase',
    'discountPercentApplied',
    'lineTotalKobo',
    'lineTotal',
  ],
};

export const orderSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    orderType: { type: 'string', enum: ['WHOLESALE', 'RETAIL'], example: 'WHOLESALE' },
    buyerId: { type: 'string', example: 'seed-user-distributor-eket' },
    sellerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    status: {
      type: 'string',
      enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'PENDING',
    },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      nullable: true,
      example: null,
    },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    totalAmountKobo: { type: 'integer', example: 1_000_000 },
    totalAmount: { type: 'number', example: 10_000 },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
    items: { type: 'array', items: orderItemSchema },
  },
  required: [
    'id',
    'orderType',
    'buyerId',
    'sellerId',
    'status',
    'paymentMethod',
    'currency',
    'totalAmountKobo',
    'totalAmount',
    'deliveryLga',
    'createdAt',
    'updatedAt',
    'items',
  ],
};

export const createWholesaleOrderBodySchema = {
  type: 'object',
  properties: {
    sellerId: {
      type: 'string',
      description: 'Farmer (FARMER role) user id that owns every ordered batch',
      example: 'seed-user-farmer-uyo',
    },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      description: 'Optional for wholesale orders; omitted means deferred payment',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          batchId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, example: 5 },
        },
        required: ['batchId', 'quantity'],
        additionalProperties: false,
      },
    },
  },
  required: ['sellerId', 'deliveryLga', 'items'],
  additionalProperties: false,
};

export const createRetailOrderBodySchema = {
  type: 'object',
  properties: {
    sellerId: {
      type: 'string',
      description: 'Distributor (DISTRIBUTOR role) user id that owns every ordered batch',
      example: 'seed-user-distributor-eket',
    },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Abak' },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      description: 'Required mock checkout choice for retail orders',
      example: 'MOCK_PAID',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          batchId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, example: 2 },
        },
        required: ['batchId', 'quantity'],
        additionalProperties: false,
      },
    },
  },
  required: ['sellerId', 'deliveryLga', 'paymentMethod', 'items'],
  additionalProperties: false,
};

const transitAssessmentSchema = {
  type: 'object',
  properties: {
    estimatedTransitHours: { type: 'number', example: 2 },
    remainingAfterTransitHours: { type: 'number', example: 70 },
    transitWarning: {
      type: 'string',
      enum: ['NONE', 'TIGHT_WINDOW', 'EXCEEDS_SHELF_LIFE'],
    },
  },
  required: ['estimatedTransitHours', 'remainingAfterTransitHours', 'transitWarning'],
};

const retailRouteBatchSchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    distributorId: { type: 'string', example: 'seed-user-distributor-eket' },
    businessName: { type: 'string', example: 'Eket Fresh Depot' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    unit: { type: 'string', example: 'bundle' },
    quantityAvailable: { type: 'integer', example: 20 },
    quantity: { type: 'integer', example: 2 },
    allocatedQuantity: { type: 'integer', example: 2 },
    unitPriceKobo: { type: 'integer', example: 250_000 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200_000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    discountPercent: { type: 'integer', example: 20 },
    lineTotalKobo: { type: 'integer', example: 400_000 },
    lineTotalNgn: { type: 'number', example: 4000 },
    lineTotal: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    hoursLeft: { type: 'number', example: 42.5 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    transitAssessment: transitAssessmentSchema,
  },
  required: [
    'batchId',
    'productId',
    'distributorId',
    'businessName',
    'lga',
    'unit',
    'quantityAvailable',
    'quantity',
    'allocatedQuantity',
    'unitPriceKobo',
    'effectiveUnitPriceKobo',
    'unitPrice',
    'effectiveUnitPrice',
    'discountPercent',
    'lineTotalKobo',
    'lineTotalNgn',
    'lineTotal',
    'currency',
    'harvestedAt',
    'expiresAt',
    'hoursLeft',
    'freshnessStatus',
    'transitAssessment',
  ],
};

const retailRouteDistributorSchema = {
  type: 'object',
  properties: {
    userId: { type: 'string', example: 'seed-user-distributor-eket' },
    businessName: { type: 'string', example: 'Eket Fresh Depot' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    coverageLgas: { type: 'array', items: { type: 'string' }, example: ['Eket', 'Uyo'] },
    storageCapacity: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    allocatedQuantity: { type: 'integer', example: 2 },
    estimatedTotalKobo: { type: 'integer', example: 400_000 },
    estimatedTotalNgn: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    batches: { type: 'array', items: retailRouteBatchSchema },
  },
  required: [
    'userId',
    'businessName',
    'lga',
    'coverageLgas',
    'storageCapacity',
    'allocatedQuantity',
    'estimatedTotalKobo',
    'estimatedTotalNgn',
    'currency',
    'batches',
  ],
};

export const createRetailRouteBodySchema = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    quantity: { type: 'integer', minimum: 1, example: 2 },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Abak' },
  },
  required: ['productId', 'quantity', 'deliveryLga'],
  additionalProperties: false,
};

export const retailRouteResponseSchema = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Abak' },
    requestedQuantity: { type: 'integer', example: 2 },
    allocatedQuantity: { type: 'integer', example: 2 },
    shortfallQuantity: { type: 'integer', example: 0 },
    isFullyMatched: { type: 'boolean', example: true },
    estimatedTotalKobo: { type: 'integer', example: 400_000 },
    estimatedTotalNgn: { type: 'number', example: 4000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    recommendedDistributors: {
      type: 'array',
      items: retailRouteDistributorSchema,
    },
    selectedBatches: {
      type: 'array',
      items: retailRouteBatchSchema,
    },
  },
  required: [
    'productId',
    'deliveryLga',
    'requestedQuantity',
    'allocatedQuantity',
    'shortfallQuantity',
    'isFullyMatched',
    'estimatedTotalKobo',
    'estimatedTotalNgn',
    'currency',
    'recommendedDistributors',
    'selectedBatches',
  ],
};

export const updateOrderStatusBodySchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'DELIVERED',
    },
    note: {
      type: 'string',
      maxLength: 500,
      description: 'Optional timeline note recorded with the status transition',
      example: 'Handed to distributor at Uyo depot',
    },
  },
  required: ['status'],
  additionalProperties: false,
};

const orderTrackingEventSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    orderId: { type: 'string', format: 'uuid' },
    fromStatus: {
      type: 'string',
      enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
      nullable: true,
      example: null,
    },
    toStatus: {
      type: 'string',
      enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'PENDING',
    },
    actorId: { type: 'string', example: 'seed-user-distributor-eket' },
    actorRole: {
      type: 'string',
      enum: ['FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN'],
      example: 'DISTRIBUTOR',
    },
    note: { type: 'string', nullable: true, example: null },
    createdAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'id',
    'orderId',
    'fromStatus',
    'toStatus',
    'actorId',
    'actorRole',
    'note',
    'createdAt',
  ],
};

export const orderTrackingResponseSchema = {
  type: 'object',
  properties: {
    orderId: { type: 'string', format: 'uuid' },
    orderType: { type: 'string', enum: ['WHOLESALE', 'RETAIL'], example: 'WHOLESALE' },
    status: {
      type: 'string',
      enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'CONFIRMED',
    },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    estimatedTransitHours: { type: 'number', example: 2 },
    events: { type: 'array', items: orderTrackingEventSchema },
  },
  required: ['orderId', 'orderType', 'status', 'deliveryLga', 'estimatedTransitHours', 'events'],
};
