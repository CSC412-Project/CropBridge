import { z } from 'zod';
import { MAX_BATCH_UNIT_PRICE_NGN, MAX_POSTGRES_INTEGER, ngnToKobo } from '../common/currency';
import { akwaIbomLgaSchema } from '../common/lgas';

export const procurementStorageSchema = z.enum(['AMBIENT', 'COOL_ROOM', 'CHILLED']);

const quantityNeededSchema = z
  .number()
  .int('quantityNeeded must be an integer')
  .positive('quantityNeeded must be greater than 0')
  .max(MAX_POSTGRES_INTEGER, `quantityNeeded must not exceed ${MAX_POSTGRES_INTEGER}`);

const maxUnitPriceSchema = z
  .number()
  .finite('maxUnitPrice must be a finite number')
  .positive('maxUnitPrice must be greater than 0')
  .max(MAX_BATCH_UNIT_PRICE_NGN, `maxUnitPrice must not exceed ${MAX_BATCH_UNIT_PRICE_NGN} NGN`)
  .refine((value) => ngnToKobo(value) > 0, {
    message: 'maxUnitPrice must be at least 0.01 NGN (1 kobo)',
  });

const targetLgasSchema = z
  .array(akwaIbomLgaSchema)
  .min(1, 'At least one target LGA is required')
  .max(31, 'No more than 31 target LGAs are allowed')
  .refine((lgas) => new Set(lgas).size === lgas.length, 'targetLgas must not contain duplicates');

/** Body schema for `POST /api/v1/procurement/match` (DISTRIBUTOR only). */
export const createProcurementMatchSchema = z
  .object({
    productId: z.uuid('productId must be a valid UUID'),
    quantityNeeded: quantityNeededSchema,
    targetLgas: targetLgasSchema.optional(),
    maxUnitPrice: maxUnitPriceSchema.optional(),
    requiredStorage: procurementStorageSchema.optional(),
  })
  .strict();

export type CreateProcurementMatchInput = z.infer<typeof createProcurementMatchSchema>;
