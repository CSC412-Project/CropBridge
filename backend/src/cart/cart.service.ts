import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { AuditService } from '../audit/audit.service';
import { CURRENCY, koboToNgn } from '../common/currency';
import { resolveRequireVerification } from '../distributors/distributor-verification';
import type { TransitAssessment } from '../common/transit-matrix';
import {
  buildOrderStatusEvent,
  OrderQuoteError,
  quoteRetailOrder,
  toOrderResponse,
  type OrderQuote,
  type OrderResponse,
} from '../orders/orders.util';
import { CartRepository } from './cart.repository';
import type { AddCartItemInput, CheckoutCartInput, UpdateCartItemInput } from './cart.schemas';
import { buildCartPreview, type CartCheckoutResponse, type CartPreviewResponse } from './cart.util';

function mapQuoteError(error: OrderQuoteError): HttpException {
  switch (error.code) {
    case 'BATCH_NOT_FOUND':
      return new NotFoundException(error.message);
    case 'EXPIRED':
    case 'INSUFFICIENT_STOCK':
      return new ConflictException(error.message);
    default:
      return new BadRequestException(error.message);
  }
}

@Injectable()
export class CartService {
  constructor(
    private readonly cartRepository: CartRepository = new CartRepository(),
    private readonly auditService: AuditService = new AuditService(),
  ) {}

  private async getPreview(userId: string, now: Date = new Date()): Promise<CartPreviewResponse> {
    const rows = await this.cartRepository.findPreviewRowsByUserId(userId);
    return buildCartPreview(rows, {
      now,
      thresholds: resolveFreshnessThresholds(),
      requireVerifiedDistributor: resolveRequireVerification(),
    });
  }

  /** Full cart preview grouped by distributor with live freshness and NGN subtotals. */
  async getCart(userId: string): Promise<CartPreviewResponse> {
    return this.getPreview(userId);
  }

  /** Add a distributor retail batch to the cart, incrementing if it already exists. */
  async addItem(userId: string, input: AddCartItemInput): Promise<CartPreviewResponse> {
    const batchInfo = await this.cartRepository.findBatchOwnerInfo(input.batchId);

    if (!batchInfo) {
      throw new NotFoundException('Batch not found');
    }
    if (batchInfo.ownerRole !== 'DISTRIBUTOR') {
      throw new BadRequestException('Cart items must reference distributor retail batches');
    }

    const now = new Date();
    await this.cartRepository.addOrIncrementCartItem(userId, input.batchId, input.quantity, now);
    return this.getPreview(userId, now);
  }

  /** Replace the quantity of an existing cart line. */
  async updateItem(
    userId: string,
    batchId: string,
    input: UpdateCartItemInput,
  ): Promise<CartPreviewResponse> {
    const existing = await this.cartRepository.findCartItem(userId, batchId);

    if (!existing) {
      throw new NotFoundException('Cart item not found');
    }

    const now = new Date();
    const updated = await this.cartRepository.updateCartItemQuantity(
      userId,
      batchId,
      input.quantity,
      now,
    );

    if (!updated) {
      throw new NotFoundException('Cart item not found');
    }

    return this.getPreview(userId, now);
  }

  /** Remove one batch line from the cart. */
  async removeItem(userId: string, batchId: string): Promise<CartPreviewResponse> {
    const deleted = await this.cartRepository.deleteCartItem(userId, batchId);

    if (!deleted) {
      throw new NotFoundException('Cart item not found');
    }

    return this.getPreview(userId);
  }

  /** Empty the entire cart. */
  async clearCart(userId: string): Promise<CartPreviewResponse> {
    await this.cartRepository.deleteAllCartItems(userId);
    return this.getPreview(userId);
  }

  /**
   * Convert the cart into one or more PENDING RETAIL orders inside a single
   * PostgreSQL transaction. Cart lines and stock rows are locked with
   * `SELECT ... FOR UPDATE`, every line is revalidated for expiry, flags,
   * distributor verification and stock, stock is decremented atomically, and
   * checked-out cart lines are deleted in the same transaction.
   */
  async checkout(userId: string, input: CheckoutCartInput): Promise<CartCheckoutResponse> {
    const requireVerified = resolveRequireVerification();
    const thresholds = resolveFreshnessThresholds();
    const now = new Date();

    const result = await this.cartRepository.withTransaction(async (scope) => {
      const lockedCartItems = await scope.lockCartItemsByUserId(userId);

      if (lockedCartItems.length === 0) {
        throw new BadRequestException('Cart is empty');
      }

      const batchIds = [...new Set(lockedCartItems.map((item) => item.batchId))].sort();
      const lockedBatches = await scope.lockBatchesByIds(batchIds);
      if (lockedBatches.length !== batchIds.length) {
        throw new ConflictException('One or more cart batches no longer exist');
      }

      const rows = await scope.findPreviewRowsByUserId(userId);
      if (rows.length === 0) {
        throw new BadRequestException('Cart is empty');
      }

      const preview = buildCartPreview(rows, {
        now,
        thresholds,
        requireVerifiedDistributor: requireVerified,
      });

      for (const item of preview.items) {
        if (item.flags.expired) {
          throw new ConflictException(`Batch ${item.batchId} has expired`);
        }
        if (item.flags.flagged) {
          throw new BadRequestException(`Batch ${item.batchId} is flagged and cannot be purchased`);
        }
        if (item.flags.unverifiedDistributor) {
          throw new ForbiddenException('Retail orders require a VERIFIED distributor seller');
        }
        if (item.flags.outOfStock) {
          throw new ConflictException(`Batch ${item.batchId} is out of stock`);
        }
        if (item.flags.insufficientStock) {
          throw new ConflictException(
            `Insufficient stock for batch ${item.batchId}: requested ${item.quantity}, available ${item.quantityAvailable}`,
          );
        }
      }

      if (
        input.distributorId !== undefined &&
        preview.items.some((item) => item.distributorId !== input.distributorId)
      ) {
        throw new BadRequestException(
          'Cart contains items from another distributor; single-distributor checkout requires all items to belong to distributorId',
        );
      }

      const grouped = new Map<
        string,
        { distributorId: string; items: { batchId: string; quantity: number }[] }
      >();
      for (const item of preview.items) {
        let group = grouped.get(item.distributorId);
        if (!group) {
          group = { distributorId: item.distributorId, items: [] };
          grouped.set(item.distributorId, group);
        }
        group.items.push({ batchId: item.batchId, quantity: item.quantity });
      }

      const createdOrders: OrderResponse[] = [];

      for (const group of grouped.values()) {
        let quote: OrderQuote;
        try {
          quote = quoteRetailOrder(
            group.distributorId,
            group.items,
            lockedBatches,
            { now, thresholds },
            input.deliveryLga,
          );
        } catch (error) {
          if (error instanceof OrderQuoteError) {
            throw mapQuoteError(error);
          }
          throw error;
        }

        const hasExceedsShelfLife = quote.lines.some(
          (line) => line.transitAssessment?.transitWarning === 'EXCEEDS_SHELF_LIFE',
        );
        if (hasExceedsShelfLife && !input.acknowledgeTransitRisk) {
          throw new BadRequestException(
            'Cannot checkout cart: one or more batches exceed shelf life after estimated transit',
          );
        }

        for (const line of quote.lines) {
          const updated = await scope.decrementBatchQuantity(line.batchId, line.quantity, now);
          if (!updated) {
            throw new ConflictException(
              `Insufficient stock for batch ${line.batchId}: requested ${line.quantity}`,
            );
          }
        }

        const order = await scope.insertOrder({
          orderType: 'RETAIL',
          buyerId: userId,
          sellerId: group.distributorId,
          status: 'PENDING',
          paymentMethod: input.paymentMethod,
          currency: CURRENCY,
          totalAmountKobo: quote.totalAmountKobo,
          deliveryLga: input.deliveryLga,
          createdAt: now,
          updatedAt: now,
        });

        if (!order) {
          throw new Error('Failed to create order during cart checkout');
        }

        const insertedItems = await scope.insertOrderItems(
          quote.lines.map((line) => ({
            orderId: order.id,
            batchId: line.batchId,
            quantity: line.quantity,
            unitPriceAtPurchaseKobo: line.unitPriceAtPurchaseKobo,
            discountPercentApplied: line.discountPercentApplied,
          })),
        );

        const createdEvent = await scope.insertOrderStatusEvent(
          buildOrderStatusEvent({
            orderId: order.id,
            fromStatus: null,
            toStatus: 'PENDING',
            actorId: userId,
            actorRole: 'CUSTOMER',
            note: null,
            createdAt: now,
          }),
        );
        if (!createdEvent) {
          throw new Error('Failed to record initial order status event');
        }

        const transitAssessments = quote.lines
          .map((line) => line.transitAssessment)
          .filter((ta): ta is TransitAssessment => ta != null);

        createdOrders.push(
          toOrderResponse(order, insertedItems, {
            transitAssessment: transitAssessments,
          }),
        );
      }

      const clearedItemCount = await scope.deleteCartItemsByIds(
        userId,
        preview.items.map((item) => item.id),
      );

      const totalAmountKobo = createdOrders.reduce((sum, order) => sum + order.totalAmountKobo, 0);

      return {
        orders: createdOrders,
        orderCount: createdOrders.length,
        totalAmountKobo,
        totalAmount: koboToNgn(totalAmountKobo),
        currency: CURRENCY,
        clearedItemCount,
      };
    });

    for (const order of result.orders) {
      await this.auditService.log({
        actorId: userId,
        actorRole: 'CUSTOMER',
        action: 'ORDER_CREATED',
        entityType: 'order',
        entityId: order.id,
        metadata: {
          orderType: order.orderType,
          sellerId: order.sellerId,
          totalAmountKobo: order.totalAmountKobo,
          source: 'cart_checkout',
        },
      });
    }

    return result;
  }
}
