export const farmerProfileSchema = {
  type: 'object',
  properties: {
    userId: { type: 'string' },
    farmName: { type: 'string' },
    phone: { type: 'string' },
    farmAddress: { type: 'string' },
    storageAvailable: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    primaryCrops: { type: 'array', items: { type: 'string' } },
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
    'farmName',
    'phone',
    'farmAddress',
    'storageAvailable',
    'primaryCrops',
    'verificationStatus',
    'onboardingCompleted',
  ],
};

export const createFarmerProfileBodySchema = {
  type: 'object',
  properties: {
    farmName: { type: 'string', minLength: 1, maxLength: 160 },
    phone: { type: 'string', minLength: 1, maxLength: 40 },
    farmAddress: { type: 'string', minLength: 1, maxLength: 300 },
    storageAvailable: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    primaryCrops: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } },
    onboardingCompleted: { type: 'boolean', default: true },
  },
  required: ['farmName', 'phone', 'farmAddress', 'storageAvailable', 'primaryCrops'],
  additionalProperties: false,
};

export const updateFarmerProfileBodySchema = {
  ...createFarmerProfileBodySchema,
  required: [],
};
