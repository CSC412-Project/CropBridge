import { AKWA_IBOM_LGAS } from '../common/lgas';

export const batchSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    ownerId: { type: 'string' },
    sourceBatchId: { type: 'string', format: 'uuid', nullable: true },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'bundle' },
    quantityAvailable: { type: 'integer', example: 25 },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    hoursLeft: { type: 'number', example: 42.5 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    discountPercent: { type: 'number', example: 20 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    isBuyable: { type: 'boolean', example: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'id',
    'productId',
    'ownerId',
    'lga',
    'unit',
    'quantityAvailable',
    'harvestedAt',
    'expiresAt',
    'hoursLeft',
    'freshnessStatus',
    'discountPercent',
    'unitPriceKobo',
    'effectiveUnitPriceKobo',
    'unitPrice',
    'effectiveUnitPrice',
    'currency',
    'isBuyable',
    'createdAt',
    'updatedAt',
  ],
};

const marketplaceProductSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string', example: 'Afang' },
    localName: { type: 'string', nullable: true, example: 'Afang' },
    category: { type: 'string', example: 'Leafy Vegetables' },
    imageUrl: { type: 'string', nullable: true, example: '/images/products/afang.jpg' },
    isHeritage: { type: 'boolean', example: true },
  },
  required: ['id', 'name', 'localName', 'category', 'imageUrl', 'isHeritage'],
};

export const marketplaceBatchSchema = {
  ...batchSchema,
  properties: {
    ...batchSchema.properties,
    ownerName: { type: 'string', example: 'Emmanuel Akpan' },
    product: marketplaceProductSchema,
  },
  required: [...batchSchema.required, 'ownerName', 'product'],
};

const traceabilityStepSchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    ownerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    ownerName: { type: 'string', example: 'Emmanuel Akpan' },
    ownerRole: { type: 'string', enum: ['FARMER', 'DISTRIBUTOR', 'CUSTOMER'], example: 'FARMER' },
    sourceBatchId: { type: 'string', format: 'uuid', nullable: true },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'basket' },
    quantityAvailable: { type: 'integer', example: 10 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    unitPrice: { type: 'number', example: 2500 },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    createdAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'batchId',
    'productId',
    'ownerId',
    'ownerName',
    'ownerRole',
    'sourceBatchId',
    'lga',
    'unit',
    'quantityAvailable',
    'unitPriceKobo',
    'unitPrice',
    'harvestedAt',
    'expiresAt',
    'createdAt',
  ],
};

export const traceabilitySchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    productName: { type: 'string', example: 'Cocoyam' },
    productLocalName: { type: 'string', nullable: true, example: 'Ede' },
    originBatchId: { type: 'string', format: 'uuid' },
    originFarmerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    originFarmerName: { type: 'string', example: 'Emmanuel Akpan' },
    originLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    shelfLifePreserved: { type: 'boolean', example: true },
    chain: { type: 'array', items: traceabilityStepSchema },
  },
  required: [
    'batchId',
    'productId',
    'productName',
    'productLocalName',
    'originBatchId',
    'originFarmerId',
    'originFarmerName',
    'originLga',
    'harvestedAt',
    'expiresAt',
    'shelfLifePreserved',
    'chain',
  ],
};

export const createBatchBodySchema = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', minLength: 1, maxLength: 50, example: 'bundle' },
    quantityAvailable: { type: 'integer', minimum: 1, example: 25 },
    unitPrice: { type: 'number', minimum: 0.01, example: 2500 },
    harvestedAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO 8601 UTC timestamp; defaults to now',
    },
    expiresAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO 8601 UTC timestamp; defaults from product.defaultShelfLifeHours',
    },
  },
  required: ['productId', 'lga', 'unit', 'quantityAvailable', 'unitPrice'],
  additionalProperties: false,
};

export const updateBatchBodySchema = {
  type: 'object',
  properties: {
    unitPrice: { type: 'number', minimum: 0.01, example: 2750 },
    quantityAvailable: { type: 'integer', minimum: 0, example: 20 },
  },
  additionalProperties: false,
  description: 'Only unitPrice (NGN) and/or quantityAvailable may be updated',
};
