import { AKWA_IBOM_LGAS } from '../common/lgas';

export const distributorProfileSchema = {
  type: 'object',
  properties: {
    userId: { type: 'string' },
    businessName: { type: 'string' },
    phone: { type: 'string' },
    warehouseAddress: { type: 'string' },
    coverageLgas: { type: 'array', items: { type: 'string' } },
    storageCapacity: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    verificationStatus: { type: 'string', enum: ['PENDING', 'VERIFIED', 'REJECTED'] },
    verificationNotes: { type: 'string', nullable: true },
    verifiedAt: { type: 'string', format: 'date-time', nullable: true },
    verifiedBy: { type: 'string', nullable: true },
    onboardingCompleted: { type: 'boolean' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'userId',
    'businessName',
    'phone',
    'warehouseAddress',
    'coverageLgas',
    'storageCapacity',
    'verificationStatus',
    'onboardingCompleted',
  ],
};

export const createDistributorProfileBodySchema = {
  type: 'object',
  properties: {
    businessName: { type: 'string', minLength: 1, maxLength: 160 },
    phone: { type: 'string', minLength: 1, maxLength: 40 },
    warehouseAddress: { type: 'string', minLength: 1, maxLength: 300 },
    coverageLgas: { type: 'array', minItems: 1, maxItems: 31, items: { type: 'string' } },
    storageCapacity: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    onboardingCompleted: { type: 'boolean', default: true },
  },
  required: ['businessName', 'phone', 'warehouseAddress', 'coverageLgas', 'storageCapacity'],
  additionalProperties: false,
};

export const updateDistributorProfileBodySchema = {
  ...createDistributorProfileBodySchema,
  required: [],
};

export const verifiedDistributorListSchema = {
  type: 'object',
  properties: {
    userId: { type: 'string', example: 'seed-user-distributor-eket' },
    businessName: { type: 'string', example: 'Eket Fresh Depot' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    coverageLgas: { type: 'array', items: { type: 'string' }, example: ['Eket', 'Uyo'] },
    storageCapacity: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
  },
  required: ['userId', 'businessName', 'lga', 'coverageLgas', 'storageCapacity'],
};
