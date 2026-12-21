import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';

/**
 * Body schema for `PATCH /api/v1/users/me`.
 * Only `name` and `lga` may be updated; role/email changes are rejected.
 */
export const updateMeSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long').optional(),
    lga: akwaIbomLgaSchema.optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.lga !== undefined, {
    message: 'At least one of name or lga must be provided',
  });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
