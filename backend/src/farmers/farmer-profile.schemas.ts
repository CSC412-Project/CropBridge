import { z } from 'zod';

export const farmerStorageSchema = z.enum(['AMBIENT', 'COOL_ROOM', 'CHILLED']);
const textField = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max);
const primaryCropsSchema = z.array(textField('primary crop', 100)).min(1).max(50);

export const createFarmerProfileSchema = z
  .object({
    farmName: textField('farmName', 160),
    phone: textField('phone', 40),
    farmAddress: textField('farmAddress', 300),
    storageAvailable: farmerStorageSchema,
    primaryCrops: primaryCropsSchema,
    onboardingCompleted: z.boolean().optional().default(true),
  })
  .strict();

export const updateFarmerProfileSchema = z
  .object({
    farmName: textField('farmName', 160).optional(),
    phone: textField('phone', 40).optional(),
    farmAddress: textField('farmAddress', 300).optional(),
    storageAvailable: farmerStorageSchema.optional(),
    primaryCrops: primaryCropsSchema.optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'At least one profile field is required');

export type CreateFarmerProfileInput = z.infer<typeof createFarmerProfileSchema>;
export type UpdateFarmerProfileInput = z.infer<typeof updateFarmerProfileSchema>;
