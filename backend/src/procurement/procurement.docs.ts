import { AKWA_IBOM_LGAS } from '../common/lgas';

export const procurementMatchBodySchema = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    quantityNeeded: { type: 'integer', minimum: 1, example: 20 },
    targetLgas: {
      type: 'array',
      items: { type: 'string', enum: [...AKWA_IBOM_LGAS] },
      description:
        'Optional target Akwa Ibom LGAs; defaults to distributor coverage LGAs plus home LGA',
    },
    maxUnitPrice: {
      type: 'number',
      minimum: 0.01,
      example: 2500,
      description: 'Optional maximum effective unit price in NGN',
    },
    requiredStorage: {
      type: 'string',
      enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'],
      description: 'Optional required batch storage condition',
    },
  },
  required: ['productId', 'quantityNeeded'],
  additionalProperties: false,
};

const transitAssessmentSchema = {
  type: 'object',
  properties: {
    estimatedTransitHours: { type: 'number', example: 2 },
    remainingAfterTransitHours: { type: 'number', example: 35.5 },
    transitWarning: {
      type: 'string',
      enum: ['NONE', 'TIGHT_WINDOW', 'EXCEEDS_SHELF_LIFE'],
    },
  },
  required: ['estimatedTransitHours', 'remainingAfterTransitHours', 'transitWarning'],
};

export const procurementAllocationSchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    farmerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    farmerName: { type: 'string', example: 'Emem Bassey' },
    farmerLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'basket' },
    quantityAvailable: { type: 'integer', example: 25 },
    quantity: { type: 'integer', example: 20 },
    allocatedQuantity: { type: 'integer', example: 20 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    discountPercent: { type: 'number', example: 20 },
    lineTotalKobo: { type: 'integer', example: 4000000 },
    lineTotalNgn: { type: 'number', example: 40000 },
    lineTotal: { type: 'number', example: 40000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    hoursLeft: { type: 'number', example: 18 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    spoilageRisk: {
      type: 'string',
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EXPIRED'],
    },
    dispatchPriority: {
      type: 'string',
      enum: ['NORMAL', 'PRIORITY', 'URGENT', 'DO_NOT_DISPATCH'],
    },
    storageNeeds: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    transitAssessment: transitAssessmentSchema,
  },
  required: [
    'batchId',
    'productId',
    'farmerId',
    'farmerName',
    'farmerLga',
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
    'spoilageRisk',
    'dispatchPriority',
    'storageNeeds',
    'transitAssessment',
  ],
};

export const procurementMatchResponseSchema = {
  type: 'object',
  properties: {
    requestedQuantity: { type: 'integer', example: 20 },
    allocatedQuantity: { type: 'integer', example: 20 },
    shortfallQuantity: { type: 'integer', example: 0 },
    isFullyMatched: { type: 'boolean', example: true },
    estimatedTotalNgn: { type: 'number', example: 40000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    allocations: { type: 'array', items: procurementAllocationSchema },
  },
  required: [
    'requestedQuantity',
    'allocatedQuantity',
    'shortfallQuantity',
    'isFullyMatched',
    'estimatedTotalNgn',
    'currency',
    'allocations',
  ],
};
