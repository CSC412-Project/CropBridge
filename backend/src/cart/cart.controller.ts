import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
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
  addCartItemBodySchema,
  cartCheckoutResponseSchema,
  cartPreviewSchema,
  checkoutCartBodySchema,
  updateCartItemBodySchema,
} from './cart.docs';
import {
  addCartItemSchema,
  cartBatchParamSchema,
  checkoutCartSchema,
  updateCartItemSchema,
  type AddCartItemInput,
  type CartBatchParam,
  type CheckoutCartInput,
  type UpdateCartItemInput,
} from './cart.schemas';
import { CartService } from './cart.service';
import type { CartCheckoutResponse, CartPreviewResponse } from './cart.util';

@ApiTags('cart')
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Get the authenticated customer cart recomputed with live freshness, effective NGN prices, issue flags and distributor-grouped subtotals',
  })
  @ApiOkResponse({
    description:
      'Raw JSON cart preview with items, distributor groups, issue flags, NGN totals and checkout readiness',
    schema: cartPreviewSchema,
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  getCart(@CurrentUser() currentUser: PublicUser): Promise<CartPreviewResponse> {
    return this.cartService.getCart(currentUser.id);
  }

  @Post('items')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Add a distributor retail batch to the customer cart (increments quantity if already present) and return the live cart preview',
  })
  @ApiBody({ schema: addCartItemBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON updated cart preview',
    schema: cartPreviewSchema,
  })
  @ApiBadRequestResponse({
    description: 'Raw JSON validation error or batch is not distributor retail stock',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  addItem(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(addCartItemSchema)) body: AddCartItemInput,
  ): Promise<CartPreviewResponse> {
    return this.cartService.addItem(currentUser.id, body);
  }

  @Patch('items/:batchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Replace the quantity of one cart line and return the live cart preview',
  })
  @ApiParam({ name: 'batchId', type: String, format: 'uuid' })
  @ApiBody({ schema: updateCartItemBodySchema })
  @ApiOkResponse({
    description: 'Raw JSON updated cart preview',
    schema: cartPreviewSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  @ApiNotFoundResponse({ description: 'Cart item not found' })
  updateItem(
    @Param(new ZodValidationPipe(cartBatchParamSchema)) params: CartBatchParam,
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateCartItemSchema)) body: UpdateCartItemInput,
  ): Promise<CartPreviewResponse> {
    return this.cartService.updateItem(currentUser.id, params.batchId, body);
  }

  @Delete('items/:batchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Remove one cart line and return the live cart preview',
  })
  @ApiParam({ name: 'batchId', type: String, format: 'uuid' })
  @ApiOkResponse({
    description: 'Raw JSON updated cart preview',
    schema: cartPreviewSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  @ApiNotFoundResponse({ description: 'Cart item not found' })
  removeItem(
    @Param(new ZodValidationPipe(cartBatchParamSchema)) params: CartBatchParam,
    @CurrentUser() currentUser: PublicUser,
  ): Promise<CartPreviewResponse> {
    return this.cartService.removeItem(currentUser.id, params.batchId);
  }

  @Delete()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Clear all items from the customer cart and return an empty cart preview',
  })
  @ApiOkResponse({
    description: 'Raw JSON empty cart preview',
    schema: cartPreviewSchema,
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires CUSTOMER role' })
  clearCart(@CurrentUser() currentUser: PublicUser): Promise<CartPreviewResponse> {
    return this.cartService.clearCart(currentUser.id);
  }

  @Post('checkout')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('CUSTOMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Checkout the cart inside one FOR UPDATE PostgreSQL transaction, creating one PENDING RETAIL order per distributor (or one for distributorId) and clearing checked-out lines',
  })
  @ApiBody({ schema: checkoutCartBodySchema })
  @ApiCreatedResponse({
    description:
      'Raw JSON created RETAIL orders with items, transit assessments, NGN totals and cleared item count',
    schema: cartCheckoutResponseSchema,
  })
  @ApiBadRequestResponse({
    description:
      'Raw JSON validation error, empty cart, flagged item, mixed distributor checkout or transit risk',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({
    description: 'Requires CUSTOMER role or VERIFIED distributor seller',
  })
  @ApiNotFoundResponse({ description: 'Cart batch not found' })
  @ApiConflictResponse({ description: 'Expired batch or insufficient/zero stock' })
  checkout(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(checkoutCartSchema)) body: CheckoutCartInput,
  ): Promise<CartCheckoutResponse> {
    return this.cartService.checkout(currentUser.id, body);
  }
}
