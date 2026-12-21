import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';

const orderItemSchema = z
  .object({
    batchId: z.uuid('batchId must be a valid UUID'),
    quantity: z
      .number()
      .int('quantity must be an integer')
      .positive('quantity must be greater than 0'),
  })
  .strict();

/** Body schema for `POST /api/v1/orders/wholesale` (DISTRIBUTOR only). */
export const createWholesaleOrderSchema = z
  .object({
    sellerId: z.string().trim().min(1, 'sellerId is required').max(255, 'sellerId is too long'),
    deliveryLga: akwaIbomLgaSchema,
    paymentMethod: z.enum(['PAY_ON_DELIVERY', 'MOCK_PAID']).optional(),
    items: z
      .array(orderItemSchema)
      .min(1, 'At least one order item is required')
      .max(50, 'An order may contain at most 50 items')
      .refine((items) => new Set(items.map((item) => item.batchId)).size === items.length, {
        message: 'Each batch may appear only once per order',
        path: ['items'],
      }),
  })
  .strict();

export type CreateWholesaleOrderInput = z.infer<typeof createWholesaleOrderSchema>;
