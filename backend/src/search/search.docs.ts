import { marketplaceBatchSchema } from '../batches/batches.docs';
import { productSchema } from '../products/products.docs';

export const unifiedSearchResponseSchema = {
  type: 'object',
  required: ['query', 'page', 'limit', 'productsTotal', 'batchesTotal', 'products', 'batches'],
  properties: {
    query: { type: 'string', nullable: true },
    page: { type: 'integer', minimum: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    productsTotal: { type: 'integer', minimum: 0 },
    batchesTotal: { type: 'integer', minimum: 0 },
    products: { type: 'array', items: productSchema },
    batches: { type: 'array', items: marketplaceBatchSchema },
  },
};
