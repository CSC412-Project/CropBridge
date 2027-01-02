import { z } from 'zod';
import { MAX_BATCH_UNIT_PRICE_NGN } from '../common/currency';
import { akwaIbomLgaSchema } from '../common/lgas';
import { batchStorageNeedsSchema, spoilageRiskQuerySchema } from '../batches/batch.schemas';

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

const optionalQueryText = z
  .string()
  .trim()
  .min(1, 'must not be empty')
  .max(100, 'must be at most 100 characters')
  .optional();

const priceQuerySchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      if (value.trim() === '') {
        return value;
      }
      return Number(value);
    }
    return value;
  },
  z
    .number()
    .finite('price must be a finite number')
    .nonnegative('price must be zero or greater')
    .max(MAX_BATCH_UNIT_PRICE_NGN, `price must not exceed ${MAX_BATCH_UNIT_PRICE_NGN} NGN`),
);

const pageQuerySchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      if (value.trim() === '') {
        return value;
      }
      return Number(value);
    }
    return value;
  },
  z.number().int('page must be an integer').min(1, 'page must be at least 1'),
);

const limitQuerySchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      if (value.trim() === '') {
        return value;
      }
      return Number(value);
    }
    return value;
  },
  z
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit must be at most 100'),
);

export const searchTypeSchema = z.enum(['products', 'batches', 'all']);

export type SearchType = z.infer<typeof searchTypeSchema>;

/** Query parameters accepted by `GET /api/v1/search`. */
export const searchQuerySchema = z
  .object({
    q: optionalQueryText,
    type: searchTypeSchema.default('all'),
    heritage: booleanQuerySchema.optional(),
    category: optionalQueryText,
    lga: akwaIbomLgaSchema.optional(),
    inSeasonNow: booleanQuerySchema.optional(),
    storageNeeds: batchStorageNeedsSchema.optional(),
    spoilageRisk: spoilageRiskQuerySchema.optional(),
    expiringSoon: booleanQuerySchema.optional(),
    minPrice: priceQuerySchema.optional(),
    maxPrice: priceQuerySchema.optional(),
    page: pageQuerySchema.default(1),
    limit: limitQuerySchema.default(20),
  })
  .refine(
    (data) =>
      data.minPrice === undefined || data.maxPrice === undefined || data.maxPrice >= data.minPrice,
    {
      message: 'maxPrice must be greater than or equal to minPrice',
      path: ['maxPrice'],
    },
  );

export type SearchQuery = z.infer<typeof searchQuerySchema>;
