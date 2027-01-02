import { AKWA_IBOM_LGAS } from '../common/lgas';

export const publicUserSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', example: 'usr_123' },
    name: { type: 'string', example: 'Akpan Effiong' },
    email: { type: 'string', format: 'email', example: 'farmer@cropbridge.test' },
    emailVerified: { type: 'boolean', example: false },
    image: { type: 'string', nullable: true, example: null },
    role: {
      type: 'string',
      enum: ['FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN'],
      example: 'FARMER',
    },
    isSuspended: { type: 'boolean', example: false },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'name', 'email', 'role', 'lga'],
};

export const updateProfileBodySchema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 100, example: 'Akpan Effiong' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
  },
  additionalProperties: false,
};
