export const temperatureLogSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    batchId: { type: 'string', format: 'uuid' },
    recordedBy: { type: 'string', example: 'seed-user-farmer-uyo' },
    recordedTempC: { type: 'number', example: 32.5 },
    storageCondition: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    temperatureBreach: { type: 'boolean', example: true },
    note: { type: 'string', nullable: true, example: 'Market stall fridge lost power' },
    recordedAt: { type: 'string', format: 'date-time' },
    createdAt: { type: 'string', format: 'date-time' },
    safeTempMinC: { type: 'number', example: 15 },
    safeTempMaxC: { type: 'number', example: 30 },
  },
  required: [
    'id',
    'batchId',
    'recordedBy',
    'recordedTempC',
    'storageCondition',
    'temperatureBreach',
    'note',
    'recordedAt',
    'createdAt',
    'safeTempMinC',
    'safeTempMaxC',
  ],
};

export const createTemperatureLogBodySchema = {
  type: 'object',
  properties: {
    recordedTempC: { type: 'number', minimum: -50, maximum: 100, example: 32.5 },
    storageCondition: { type: 'string', enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'] },
    note: { type: 'string', maxLength: 500, description: 'Optional human note' },
    recordedAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO 8601 timestamp; defaults to now',
    },
  },
  required: ['recordedTempC', 'storageCondition'],
  additionalProperties: false,
};
