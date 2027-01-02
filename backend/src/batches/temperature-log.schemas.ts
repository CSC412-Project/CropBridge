import { z } from 'zod';

const isoDateTimeSchema = z.iso
  .datetime({ offset: true, message: 'must be an ISO 8601 date-time' })
  .transform((value) => new Date(value));

const storageConditionSchema = z.enum(['AMBIENT', 'COOL_ROOM', 'CHILLED']);

/** Body schema for `POST /api/v1/batches/:id/temperature-logs`. */
export const createTemperatureLogSchema = z
  .object({
    recordedTempC: z
      .number()
      .finite('recordedTempC must be a finite number')
      .min(-50, 'recordedTempC must be at least -50°C')
      .max(100, 'recordedTempC must not exceed 100°C'),
    storageCondition: storageConditionSchema,
    note: z
      .string()
      .trim()
      .min(1, 'note must not be empty')
      .max(500, 'note is too long')
      .optional(),
    recordedAt: isoDateTimeSchema.optional(),
  })
  .strict();

export type CreateTemperatureLogInput = z.infer<typeof createTemperatureLogSchema>;

/** Query schema for `GET /api/v1/batches/:id/temperature-logs` (no filters yet). */
export const listTemperatureLogsQuerySchema = z.object({}).strict();

export type ListTemperatureLogsQuery = z.infer<typeof listTemperatureLogsQuerySchema>;
