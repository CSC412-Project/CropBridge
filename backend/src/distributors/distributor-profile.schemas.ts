import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';

export const distributorStorageSchema = z.enum(['AMBIENT', 'COOL_ROOM', 'CHILLED']);
const textField = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max);
const coverageLgasSchema = z
  .array(akwaIbomLgaSchema)
  .min(1, 'At least one coverage LGA is required')
  .max(31)
  .refine((lgas) => new Set(lgas).size === lgas.length, 'coverageLgas must not contain duplicates');

export const createDistributorProfileSchema = z
  .object({
    businessName: textField('businessName', 160),
    phone: textField('phone', 40),
    warehouseAddress: textField('warehouseAddress', 300),
    coverageLgas: coverageLgasSchema,
    storageCapacity: distributorStorageSchema,
    onboardingCompleted: z.boolean().optional().default(true),
  })
  .strict();

export const updateDistributorProfileSchema = z
  .object({
    businessName: textField('businessName', 160).optional(),
    phone: textField('phone', 40).optional(),
    warehouseAddress: textField('warehouseAddress', 300).optional(),
    coverageLgas: coverageLgasSchema.optional(),
    storageCapacity: distributorStorageSchema.optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one profile field is required');

export type CreateDistributorProfileInput = z.infer<typeof createDistributorProfileSchema>;
export type UpdateDistributorProfileInput = z.infer<typeof updateDistributorProfileSchema>;

/** Query parameters accepted by public `GET /api/v1/distributors/verified`. */
export const listVerifiedDistributorsQuerySchema = z.object({
  lga: akwaIbomLgaSchema.optional(),
});

export type ListVerifiedDistributorsQuery = z.infer<typeof listVerifiedDistributorsQuerySchema>;
