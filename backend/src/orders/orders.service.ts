import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { CURRENCY } from '../common/currency';
import { getDb } from '../db';
import { batches, orderItems, orders, user, type OrderStatus } from '../db/schema';
import type { CreateWholesaleOrderInput } from './order.schemas';
import {
  buildWholesaleChildBatch,
  OrderQuoteError,
  OrderTransitionError,
  quoteWholesaleOrder,
  resolveWholesaleStatusTransition,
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

function mapTransitionError(error: OrderTransitionError): HttpException {
  switch (error.code) {
    case 'ORDER_NOT_WHOLESALE':
      return new BadRequestException(error.message);
    case 'ACTOR_NOT_ALLOWED':
      return new ForbiddenException(error.message);
    case 'INVALID_TRANSITION':
      return new ConflictException(error.message);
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

  /**
   * Transition a WHOLESALE order status inside one PostgreSQL transaction.
   * Locks the order row (and guards the status update with `WHERE status =
   * current`) so cancel stock restoration and delivery child-batch spawning
   * happen exactly once. Delivery spawns distributor child batches that copy
   * the farmer's original `harvestedAt`/`expiresAt` verbatim.
   */
  async updateWholesaleStatus(
    orderId: string,
    actorId: string,
    targetStatus: OrderStatus,
  ): Promise<OrderResponse> {
    const db = getDb();

    return db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      const [actor] = await tx
        .select({ id: user.id, role: user.role, lga: user.lga })
        .from(user)
        .where(eq(user.id, actorId))
        .limit(1);

      if (!actor) {
        throw new UnauthorizedException('Authenticated user not found');
      }

      let transition: ReturnType<typeof resolveWholesaleStatusTransition>;
      try {
        transition = resolveWholesaleStatusTransition({
          order,
          actorId: actor.id,
          actorRole: actor.role,
          targetStatus,
        });
      } catch (error) {
        if (error instanceof OrderTransitionError) {
          throw mapTransitionError(error);
        }
        throw error;
      }

      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id))
        .orderBy(asc(orderItems.id));
      const now = new Date();

      const [updatedOrder] = await tx
        .update(orders)
        .set({ status: transition.nextStatus, updatedAt: now })
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
        .returning();

      if (!updatedOrder) {
        throw new ConflictException('Order status changed concurrently');
      }

      if (transition.sideEffect === 'SPAWN_CHILD_BATCHES') {
        const [distributor] = await tx
          .select({ id: user.id, role: user.role, lga: user.lga })
          .from(user)
          .where(eq(user.id, order.buyerId))
          .limit(1);

        if (!distributor || distributor.role !== 'DISTRIBUTOR') {
          throw new ConflictException('Wholesale buyer is not a DISTRIBUTOR');
        }

        const sourceBatches = await tx
          .select()
          .from(batches)
          .where(
            inArray(
              batches.id,
              items.map((item) => item.batchId),
            ),
          )
          .orderBy(asc(batches.id));
        const sourceById = new Map(sourceBatches.map((batch) => [batch.id, batch]));

        const childBatches = items.map((item) => {
          const source = sourceById.get(item.batchId);
          if (!source) {
            throw new NotFoundException(`Batch ${item.batchId} not found`);
          }
          return buildWholesaleChildBatch(
            item,
            source,
            { id: distributor.id, lga: distributor.lga },
            now,
          );
        });

        if (childBatches.length > 0) {
          await tx.insert(batches).values(childBatches);
        }
      } else if (transition.sideEffect === 'RESTORE_STOCK') {
        for (const item of items) {
          await tx
            .update(batches)
            .set({
              quantityAvailable: sql`${batches.quantityAvailable} + ${item.quantity}`,
              updatedAt: now,
            })
            .where(eq(batches.id, item.batchId));
        }
      }

      return toOrderResponse(updatedOrder, items);
    });
  }
}
