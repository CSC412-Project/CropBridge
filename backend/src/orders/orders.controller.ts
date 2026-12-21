import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  createRetailOrderSchema,
  createWholesaleOrderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
  type CreateRetailOrderInput,
  type CreateWholesaleOrderInput,
  type ListOrdersQuery,
  type OrderIdParam,
  type UpdateOrderStatusInput,
} from './order.schemas';
import { OrdersService } from './orders.service';
import type { OrderResponse } from './orders.util';

const orderItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    batchId: { type: 'string', format: 'uuid' },
    quantity: { type: 'integer', example: 5 },
    unitPriceAtPurchaseKobo: { type: 'integer', example: 200_000 },
    unitPriceAtPurchase: { type: 'number', example: 2000 },
    discountPercentApplied: { type: 'integer', example: 20 },
    lineTotalKobo: { type: 'integer', example: 1_000_000 },
    lineTotal: { type: 'number', example: 10_000 },
  },
  required: [
    'id',
    'batchId',
    'quantity',
    'unitPriceAtPurchaseKobo',
    'unitPriceAtPurchase',
    'discountPercentApplied',
    'lineTotalKobo',
    'lineTotal',
  ],
};

const orderSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    orderType: { type: 'string', enum: ['WHOLESALE', 'RETAIL'], example: 'WHOLESALE' },
    buyerId: { type: 'string', example: 'seed-user-distributor-eket' },
    sellerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    status: {
      type: 'string',
      enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'PENDING',
    },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      nullable: true,
      example: null,
    },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    totalAmountKobo: { type: 'integer', example: 1_000_000 },
    totalAmount: { type: 'number', example: 10_000 },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
    items: { type: 'array', items: orderItemSchema },
  },
  required: [
    'id',
    'orderType',
    'buyerId',
    'sellerId',
    'status',
    'paymentMethod',
    'currency',
    'totalAmountKobo',
    'totalAmount',
    'deliveryLga',
    'createdAt',
    'updatedAt',
    'items',
  ],
};

const createWholesaleOrderBodySchema = {
  type: 'object',
  properties: {
    sellerId: {
      type: 'string',
      description: 'Farmer (FARMER role) user id that owns every ordered batch',
      example: 'seed-user-farmer-uyo',
    },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      description: 'Optional for wholesale orders; omitted means deferred payment',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          batchId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, example: 5 },
        },
        required: ['batchId', 'quantity'],
        additionalProperties: false,
      },
    },
  },
  required: ['sellerId', 'deliveryLga', 'items'],
  additionalProperties: false,
};

const createRetailOrderBodySchema = {
  type: 'object',
  properties: {
    sellerId: {
      type: 'string',
      description: 'Distributor (DISTRIBUTOR role) user id that owns every ordered batch',
      example: 'seed-user-distributor-eket',
    },
    deliveryLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Abak' },
    paymentMethod: {
      type: 'string',
      enum: ['PAY_ON_DELIVERY', 'MOCK_PAID'],
      description: 'Required mock checkout choice for retail orders',
      example: 'MOCK_PAID',
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        properties: {
          batchId: { type: 'string', format: 'uuid' },
          quantity: { type: 'integer', minimum: 1, example: 2 },
        },
        required: ['batchId', 'quantity'],
        additionalProperties: false,
      },
    },
  },
  required: ['sellerId', 'deliveryLga', 'paymentMethod', 'items'],
  additionalProperties: false,
};

const updateOrderStatusBodySchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['CONFIRMED', 'DELIVERED', 'CANCELLED'],
      example: 'DELIVERED',
    },
  },
  required: ['status'],
  additionalProperties: false,
};

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post('wholesale')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('DISTRIBUTOR')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Create a wholesale order from one FARMER seller (DISTRIBUTOR only) with atomic FOR UPDATE stock locking',
  })
  @ApiBody({ schema: createWholesaleOrderBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON PENDING wholesale order with items, near-expiry markdown and NGN totals',
    schema: orderSchema,
  })
  @ApiBadRequestResponse({
    description: 'Raw JSON validation error, non-FARMER seller, or mixed-seller items',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires DISTRIBUTOR role' })
  @ApiNotFoundResponse({ description: 'Seller or batch not found' })
  @ApiConflictResponse({ description: 'Expired batch or insufficient stock' })
  createWholesale(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createWholesaleOrderSchema)) body: CreateWholesaleOrderInput,
  ): Promise<OrderResponse> {
    return this.ordersService.createWholesale(currentUser.id, body);
  }

  @Post('retail')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Create a retail order from one DISTRIBUTOR seller (CUSTOMER only) with mock checkout and atomic FOR UPDATE stock locking',
  })
  @ApiBody({ schema: createRetailOrderBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON PENDING retail order with items, near-expiry markdown and NGN totals',
    schema: orderSchema,
  })
  @ApiBadRequestResponse({
    description:
      'Raw JSON validation error, non-DISTRIBUTOR seller, or farmer-direct/mixed-seller items',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  @ApiNotFoundResponse({ description: 'Seller or batch not found' })
  @ApiConflictResponse({ description: 'Expired batch or insufficient stock' })
  createRetail(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createRetailOrderSchema)) body: CreateRetailOrderInput,
  ): Promise<OrderResponse> {
    return this.ordersService.createRetail(currentUser.id, body);
  }

  @Get()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR', 'CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'List orders where the authenticated user is buyer or seller (newest first), optionally filtered by orderType and status',
  })
  @ApiQuery({
    name: 'orderType',
    required: false,
    enum: ['WHOLESALE', 'RETAIL'],
    description: 'Filter to one order tier',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'],
    description: 'Filter to one lifecycle status',
  })
  @ApiOkResponse({
    description: 'Raw JSON array of role-scoped orders with items and NGN totals',
    schema: { type: 'array', items: orderSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  list(
    @CurrentUser() currentUser: PublicUser,
    @Query(new ZodValidationPipe(listOrdersQuerySchema)) query: ListOrdersQuery,
  ): Promise<OrderResponse[]> {
    return this.ordersService.listOrders(currentUser.id, query);
  }

  @Get(':id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR', 'CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Get one order with items and NGN totals (buyer or seller only)',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({
    description: 'Raw JSON order with items and NGN totals',
    schema: orderSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Only the order buyer or seller may view it' })
  @ApiNotFoundResponse({ description: 'Order not found' })
  getById(
    @Param(new ZodValidationPipe(orderIdParamSchema)) params: OrderIdParam,
    @CurrentUser() currentUser: PublicUser,
  ): Promise<OrderResponse> {
    return this.ordersService.getOrder(params.id, currentUser.id);
  }

  @Patch(':id/status')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR', 'CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Transition a WHOLESALE (FARMER seller / DISTRIBUTOR buyer) or RETAIL (DISTRIBUTOR seller / CUSTOMER buyer) order; wholesale delivery spawns traced child batches and every cancel restores stock once',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ schema: updateOrderStatusBodySchema })
  @ApiOkResponse({
    description: 'Raw JSON updated order with items and NGN totals',
    schema: orderSchema,
  })
  @ApiBadRequestResponse({
    description: 'Raw JSON validation error or unsupported order type',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({
    description:
      'Only the order seller (FARMER/DISTRIBUTOR) or buyer (DISTRIBUTOR/CUSTOMER) may update the order',
  })
  @ApiNotFoundResponse({ description: 'Order not found' })
  @ApiConflictResponse({
    description: 'Invalid lifecycle transition (including already cancelled/delivered orders)',
  })
  updateStatus(
    @Param(new ZodValidationPipe(orderIdParamSchema)) params: OrderIdParam,
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateOrderStatusSchema)) body: UpdateOrderStatusInput,
  ): Promise<OrderResponse> {
    return this.ordersService.updateStatus(params.id, currentUser.id, body.status);
  }
}
