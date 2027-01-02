import { z } from 'zod';
import { MAX_POSTGRES_INTEGER } from '../common/currency';
import { akwaIbomLgaSchema } from '../common/lgas';

const cartQuantitySchema = z
  .number()
  .int('quantity must be an integer')
  .positive('quantity must be greater than 0')
  .max(MAX_POSTGRES_INTEGER, `quantity must not exceed ${MAX_POSTGRES_INTEGER}`);

/** Body schema for `POST /api/v1/cart/items` (CUSTOMER only). */
export const addCartItemSchema = z
  .object({
    batchId: z.uuid('batchId must be a valid UUID'),
    quantity: cartQuantitySchema,
  })
  .strict();

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

/** Body schema for `PATCH /api/v1/cart/items/:batchId` (CUSTOMER only). */
export const updateCartItemSchema = z
  .object({
    quantity: cartQuantitySchema,
  })
  .strict();

export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

/** Route params accepted by cart item mutations. */
export const cartBatchParamSchema = z.object({
  batchId: z.uuid('batchId must be a valid UUID'),
});

export type CartBatchParam = z.infer<typeof cartBatchParamSchema>;

/** Body schema for `POST /api/v1/cart/checkout` (CUSTOMER only). */
export const checkoutCartSchema = z
  .object({
    deliveryLga: akwaIbomLgaSchema,
    paymentMethod: z.enum(['PAY_ON_DELIVERY', 'MOCK_PAID'], {
      message: 'paymentMethod must be one of PAY_ON_DELIVERY or MOCK_PAID',
    }),
    distributorId: z
      .string()
      .trim()
      .min(1, 'distributorId cannot be empty')
      .max(255, 'distributorId is too long')
      .optional(),
    acknowledgeTransitRisk: z.boolean().default(false),
  })
  .strict();

export type CheckoutCartInput = z.infer<typeof checkoutCartSchema>;
