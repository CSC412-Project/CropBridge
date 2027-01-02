import { z } from 'zod';
import { MAX_POSTGRES_INTEGER } from '../common/currency';
import { akwaIbomLgaSchema } from '../common/lgas';

const orderItemSchema = z
  .object({
    batchId: z.uuid('batchId must be a valid UUID'),
    quantity: z
      .number()
      .int('quantity must be an integer')
      .positive('quantity must be greater than 0')
      .max(MAX_POSTGRES_INTEGER, `quantity must not exceed ${MAX_POSTGRES_INTEGER}`),
  })
  .strict();

const orderItemsSchema = z
  .array(orderItemSchema)
  .min(1, 'At least one order item is required')
  .max(50, 'An order may contain at most 50 items')
  .refine((items) => new Set(items.map((item) => item.batchId)).size === items.length, {
    message: 'Each batch may appear only once per order',
    path: ['items'],
  });

/** Body schema for `POST /api/v1/orders/wholesale` (DISTRIBUTOR only). */
export const createWholesaleOrderSchema = z
  .object({
    sellerId: z.string().trim().min(1, 'sellerId is required').max(255, 'sellerId is too long'),
    deliveryLga: akwaIbomLgaSchema,
    paymentMethod: z.enum(['PAY_ON_DELIVERY', 'MOCK_PAID']).optional(),
    items: orderItemsSchema,
    acknowledgeTransitRisk: z.boolean().default(false),
  })
  .strict();

export type CreateWholesaleOrderInput = z.infer<typeof createWholesaleOrderSchema>;

/** Body schema for `POST /api/v1/orders/retail` (CUSTOMER only, mock checkout). */
export const createRetailOrderSchema = z
  .object({
    sellerId: z.string().trim().min(1, 'sellerId is required').max(255, 'sellerId is too long'),
    deliveryLga: akwaIbomLgaSchema,
    paymentMethod: z.enum(['PAY_ON_DELIVERY', 'MOCK_PAID'], {
      message: 'paymentMethod must be one of PAY_ON_DELIVERY or MOCK_PAID',
    }),
    items: orderItemsSchema,
    acknowledgeTransitRisk: z.boolean().default(false),
  })
  .strict();

export type CreateRetailOrderInput = z.infer<typeof createRetailOrderSchema>;

/** Body schema for `POST /api/v1/orders/retail/route` (CUSTOMER only, read-only). */
export const createRetailRouteSchema = z
  .object({
    productId: z.uuid('productId must be a valid UUID'),
    quantity: z
      .number()
      .int('quantity must be an integer')
      .positive('quantity must be greater than 0')
      .max(MAX_POSTGRES_INTEGER, `quantity must not exceed ${MAX_POSTGRES_INTEGER}`),
    deliveryLga: akwaIbomLgaSchema,
  })
  .strict();

export type CreateRetailRouteInput = z.infer<typeof createRetailRouteSchema>;

/** Route params accepted by `PATCH /api/v1/orders/:id/status`. */
export const orderIdParamSchema = z.object({
  id: z.uuid('id must be a valid UUID'),
});

export type OrderIdParam = z.infer<typeof orderIdParamSchema>;

/** Query parameters accepted by `GET /api/v1/orders`. */
export const listOrdersQuerySchema = z.object({
  orderType: z
    .enum(['WHOLESALE', 'RETAIL'], {
      message: 'orderType must be one of WHOLESALE or RETAIL',
    })
    .optional(),
  status: z
    .enum(['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'], {
      message: 'status must be one of PENDING, CONFIRMED, DELIVERED or CANCELLED',
    })
    .optional(),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

/** Body schema for `PATCH /api/v1/orders/:id/status`. */
export const updateOrderStatusSchema = z
  .object({
    status: z.enum(['CONFIRMED', 'DELIVERED', 'CANCELLED'], {
      message: 'status must be one of CONFIRMED, DELIVERED or CANCELLED',
    }),
    note: z
      .string()
      .trim()
      .min(1, 'note must not be empty')
      .max(500, 'note must be at most 500 characters')
      .optional(),
  })
  .strict();

export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
