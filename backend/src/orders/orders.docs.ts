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

export const updateOrderStatusBodySchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'DELIVERED',
    },
  },
  required: ['status'],
  additionalProperties: false,
};
