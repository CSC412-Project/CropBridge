import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';
import { MAX_BATCH_UNIT_PRICE_NGN, MAX_POSTGRES_INTEGER, ngnToKobo } from '../common/currency';

const isoDateTimeSchema = z.iso
  .datetime({ offset: true, message: 'must be an ISO 8601 date-time' })
  .transform((value) => new Date(value));

const unitPriceSchema = z
  .number()
  .finite('unitPrice must be a finite number')
  .positive('unitPrice must be greater than 0')
  .max(MAX_BATCH_UNIT_PRICE_NGN, `unitPrice must not exceed ${MAX_BATCH_UNIT_PRICE_NGN} NGN`)
  .refine((value) => ngnToKobo(value) > 0, {
    message: 'unitPrice must be at least 0.01 NGN (1 kobo)',
  });

const unitSchema = z.string().trim().min(1, 'unit is required').max(50, 'unit is too long');

/** Body schema for `POST /api/v1/batches` (FARMER only). */
export const createBatchSchema = z
  .object({
    productId: z.uuid('productId must be a valid UUID'),
    lga: akwaIbomLgaSchema,
    unit: unitSchema,
    quantityAvailable: z
      .number()
      .int('quantityAvailable must be an integer')
      .positive('quantityAvailable must be greater than 0')
      .max(MAX_POSTGRES_INTEGER, `quantityAvailable must not exceed ${MAX_POSTGRES_INTEGER}`),
    unitPrice: unitPriceSchema,
    harvestedAt: isoDateTimeSchema.optional(),
    expiresAt: isoDateTimeSchema.optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.expiresAt === undefined ||
      data.harvestedAt === undefined ||
      data.expiresAt.getTime() > data.harvestedAt.getTime(),
    {
      message: 'expiresAt must be after harvestedAt',
      path: ['expiresAt'],
    },
  );

export type CreateBatchInput = z.infer<typeof createBatchSchema>;

/** Body schema for `PATCH /api/v1/batches/:id` (owner only; price/quantity only). */
export const updateBatchSchema = z
  .object({
    unitPrice: unitPriceSchema.optional(),
    quantityAvailable: z
      .number()
      .int('quantityAvailable must be an integer')
      .nonnegative('quantityAvailable must be zero or greater')
      .max(MAX_POSTGRES_INTEGER, `quantityAvailable must not exceed ${MAX_POSTGRES_INTEGER}`)
      .optional(),
  })
  .strict()
  .refine((data) => data.unitPrice !== undefined || data.quantityAvailable !== undefined, {
    message: 'At least one of unitPrice or quantityAvailable must be provided',
  });

export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;

const booleanQuerySchema = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  return value;
}, z.boolean());

/** Route params accepted by `/api/v1/batches/:id`. */
export const batchIdParamSchema = z.object({
  id: z.uuid('id must be a valid UUID'),
});

export type BatchIdParam = z.infer<typeof batchIdParamSchema>;

/** Query parameters accepted by `/api/v1/batches/wholesale` and `/retail`. */
export const listMarketplaceBatchesQuerySchema = z.object({
  productId: z.uuid('productId must be a valid UUID').optional(),
  lga: akwaIbomLgaSchema.optional(),
  expiringSoon: booleanQuerySchema.optional(),
  heritage: booleanQuerySchema.optional(),
});

export type ListMarketplaceBatchesQuery = z.infer<typeof listMarketplaceBatchesQuerySchema>;
