import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { CURRENCY } from '../common/currency';
import { getDb } from '../db';
import { batches, orderItems, orders, user } from '../db/schema';
import type { CreateWholesaleOrderInput } from './order.schemas';
import {
  OrderQuoteError,
  quoteWholesaleOrder,
  toOrderResponse,
  type OrderResponse,
} from './orders.util';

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
export class OrdersService {
  /**
   * Create a wholesale order (DISTRIBUTOR -> single FARMER seller) inside one
   * PostgreSQL transaction. Locks the requested batches with `SELECT ... FOR
   * UPDATE`, validates ownership/expiry/stock, applies the near-expiry
   * markdown, decrements stock atomically, and inserts order + items.
   */
  async createWholesale(buyerId: string, input: CreateWholesaleOrderInput): Promise<OrderResponse> {
    const db = getDb();

    return db.transaction(async (tx) => {
      const [seller] = await tx
        .select({ id: user.id, role: user.role })
        .from(user)
        .where(eq(user.id, input.sellerId))
        .limit(1);

      if (!seller) {
        throw new NotFoundException('Seller not found');
      }
      if (seller.role !== 'FARMER') {
        throw new BadRequestException('Wholesale orders require a FARMER seller');
      }
      if (seller.id === buyerId) {
        throw new BadRequestException('A seller cannot buy their own wholesale stock');
      }

      const batchIds = input.items.map((item) => item.batchId);
      const lockedBatches = await tx
        .select()
        .from(batches)
        .where(inArray(batches.id, batchIds))
        .orderBy(asc(batches.id))
        .for('update');

      const now = new Date();
      const thresholds = resolveFreshnessThresholds();

      let quote: ReturnType<typeof quoteWholesaleOrder>;
      try {
        quote = quoteWholesaleOrder(input.sellerId, input.items, lockedBatches, {
          now,
          thresholds,
        });
      } catch (error) {
        if (error instanceof OrderQuoteError) {
          throw mapQuoteError(error);
        }
        throw error;
      }

      const lockedById = new Map(lockedBatches.map((batch) => [batch.id, batch]));
      for (const line of quote.lines) {
        const locked = lockedById.get(line.batchId);
        if (!locked) {
          throw new Error('Locked batch missing during stock decrement');
        }
        await tx
          .update(batches)
          .set({
            quantityAvailable: locked.quantityAvailable - line.quantity,
            updatedAt: now,
          })
          .where(eq(batches.id, line.batchId));
      }

      const [order] = await tx
        .insert(orders)
        .values({
          orderType: 'WHOLESALE',
          buyerId,
          sellerId: input.sellerId,
          status: 'PENDING',
          paymentMethod: input.paymentMethod ?? null,
          currency: CURRENCY,
          totalAmountKobo: quote.totalAmountKobo,
          deliveryLga: input.deliveryLga,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (!order) {
        throw new Error('Failed to create order');
      }

      const insertedItems = await tx
        .insert(orderItems)
        .values(
          quote.lines.map((line) => ({
            orderId: order.id,
            batchId: line.batchId,
            quantity: line.quantity,
            unitPriceAtPurchaseKobo: line.unitPriceAtPurchaseKobo,
            discountPercentApplied: line.discountPercentApplied,
          })),
        )
        .returning();

      return toOrderResponse(order, insertedItems);
    });
  }
}
