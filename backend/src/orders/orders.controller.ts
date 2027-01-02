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
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  createRetailOrderSchema,
  createRetailRouteSchema,
  createWholesaleOrderSchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
  updateOrderStatusSchema,
  type CreateRetailOrderInput,
  type CreateRetailRouteInput,
  type CreateWholesaleOrderInput,
  type ListOrdersQuery,
  type OrderIdParam,
  type UpdateOrderStatusInput,
} from './order.schemas';
import {
  createRetailOrderBodySchema,
  createRetailRouteBodySchema,
  createWholesaleOrderBodySchema,
  orderSchema,
  orderTrackingResponseSchema,
  retailRouteResponseSchema,
  updateOrderStatusBodySchema,
} from './orders.docs';
import { OrdersService } from './orders.service';
import type { OrderResponse, OrderTrackingResponse } from './orders.util';
import type { RetailRoutePlan } from './retail-routing.util';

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

  @Post('retail/route')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Recommend verified distributors covering deliveryLga with selected FEFO batches, transit assessment and estimated NGN total (CUSTOMER only, read-only)',
  })
  @ApiBody({ schema: createRetailRouteBodySchema })
  @ApiCreatedResponse({
    description:
      'Raw JSON retail routing plan with recommended verified distributors, FEFO batches, transit assessment and NGN total',
    schema: retailRouteResponseSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  routeRetail(
    @Body(new ZodValidationPipe(createRetailRouteSchema)) body: CreateRetailRouteInput,
  ): Promise<RetailRoutePlan> {
    return this.ordersService.routeRetail(body);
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

  @Get(':id/tracking')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Get chronological status timeline for an order with delivery LGA and estimated transit hours (buyer, seller or ADMIN only)',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({
    description: 'Raw JSON order tracking payload with current status and chronological events',
    schema: orderTrackingResponseSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({
    description: 'Only the order buyer, seller or an ADMIN may view order tracking',
  })
  @ApiNotFoundResponse({ description: 'Order not found' })
  getTracking(
    @Param(new ZodValidationPipe(orderIdParamSchema)) params: OrderIdParam,
    @CurrentUser() currentUser: PublicUser,
  ): Promise<OrderTrackingResponse> {
    return this.ordersService.getOrderTracking(params.id, currentUser.id);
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
    return this.ordersService.updateStatus(params.id, currentUser.id, body.status, body.note);
  }
}
