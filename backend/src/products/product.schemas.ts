import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';

const heritageQuerySchema = z.preprocess((value) => {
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

const optionalQueryText = z
  .string()
  .trim()
  .min(1, 'must not be empty')
  .max(100, 'must be at most 100 characters')
  .optional();

/** Query parameters accepted by `GET /api/v1/products`. */
export const listProductsQuerySchema = z.object({
  heritage: heritageQuerySchema.optional(),
  category: optionalQueryText,
  search: optionalQueryText,
});

export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;

/** Query parameters accepted by `GET /api/v1/products/:id`. */
export const productDetailQuerySchema = z.object({
  lga: akwaIbomLgaSchema.optional(),
});

export type ProductDetailQuery = z.infer<typeof productDetailQuerySchema>;

/** Route params accepted by `GET /api/v1/products/:id`. */
export const productIdParamSchema = z.object({
  id: z.uuid('id must be a valid UUID'),
});

export type ProductIdParam = z.infer<typeof productIdParamSchema>;
