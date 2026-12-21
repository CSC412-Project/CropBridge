import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { CURRENCY } from '../common/currency';
import { getDb } from '../db';
import {
  batches,
  orderItems,
  orders,
  user,
  type OrderStatus,
  type OrderType,
  type PaymentMethod,
  type UserRole,
} from '../db/schema';
import type {
  CreateRetailOrderInput,
  CreateWholesaleOrderInput,
  ListOrdersQuery,
} from './order.schemas';
import {
  buildWholesaleChildBatch,
  groupOrderItemsByOrderId,
  OrderQuoteError,
  OrderTransitionError,
  quoteRetailOrder,
  quoteWholesaleOrder,
  resolveOrderStatusTransition,
  toOrderResponse,
  type OrderQuote,
  type OrderQuoteItem,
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
    case 'ORDER_TYPE_NOT_SUPPORTED':
      return new BadRequestException(error.message);
    case 'ACTOR_NOT_ALLOWED':
      return new ForbiddenException(error.message);
    case 'INVALID_TRANSITION':
      return new ConflictException(error.message);
  }
}

interface CreateOrderParams {
  orderType: OrderType;
  buyerId: string;
  sellerId: string;
  sellerRole: UserRole;
  sellerRoleError: string;
  selfPurchaseError: string;
  deliveryLga: string;
  paymentMethod: PaymentMethod | null;
  items: readonly OrderQuoteItem[];
  quote: typeof quoteWholesaleOrder;
}

@Injectable()
export class OrdersService {
  /**
   * Create a wholesale order (DISTRIBUTOR -> single FARMER seller) inside one
   * PostgreSQL transaction with `SELECT ... FOR UPDATE` batch locks.
   */
  async createWholesale(buyerId: string, input: CreateWholesaleOrderInput): Promise<OrderResponse> {
    return this.createOrder({
      orderType: 'WHOLESALE',
      buyerId,
      sellerId: input.sellerId,
      sellerRole: 'FARMER',
      sellerRoleError: 'Wholesale orders require a FARMER seller',
      selfPurchaseError: 'A seller cannot buy their own wholesale stock',
      deliveryLga: input.deliveryLga,
      paymentMethod: input.paymentMethod ?? null,
      items: input.items,
      quote: quoteWholesaleOrder,
    });
  }

  /**
   * Create a retail order (CUSTOMER -> single DISTRIBUTOR seller) inside one
   * PostgreSQL transaction with `SELECT ... FOR UPDATE` batch locks. End users
   * never buy directly from farmers.
   */
  async createRetail(buyerId: string, input: CreateRetailOrderInput): Promise<OrderResponse> {
    return this.createOrder({
      orderType: 'RETAIL',
      buyerId,
      sellerId: input.sellerId,
      sellerRole: 'DISTRIBUTOR',
      sellerRoleError: 'Retail orders require a DISTRIBUTOR seller',
      selfPurchaseError: 'A seller cannot buy their own retail stock',
      deliveryLga: input.deliveryLga,
      paymentMethod: input.paymentMethod,
      items: input.items,
      quote: quoteRetailOrder,
    });
  }

  /**
   * Shared transactional order creation for both tiers: verifies the seller
   * role, locks batches with `SELECT ... FOR UPDATE`, prices them with the
   * compute-on-read near-expiry markdown, decrements stock atomically, and
   * inserts the order plus item snapshots.
   */
  private async createOrder(params: CreateOrderParams): Promise<OrderResponse> {
    const db = getDb();

    return db.transaction(async (tx) => {
      const [seller] = await tx
        .select({ id: user.id, role: user.role })
        .from(user)
        .where(eq(user.id, params.sellerId))
        .limit(1);

      if (!seller) {
        throw new NotFoundException('Seller not found');
      }
      if (seller.role !== params.sellerRole) {
        throw new BadRequestException(params.sellerRoleError);
      }
      if (seller.id === params.buyerId) {
        throw new BadRequestException(params.selfPurchaseError);
      }

      const batchIds = params.items.map((item) => item.batchId);
      const lockedBatches = await tx
        .select()
        .from(batches)
        .where(inArray(batches.id, batchIds))
        .orderBy(asc(batches.id))
        .for('update');

      const now = new Date();
      const thresholds = resolveFreshnessThresholds();

      let quote: OrderQuote;
      try {
        quote = params.quote(params.sellerId, params.items, lockedBatches, {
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
          orderType: params.orderType,
          buyerId: params.buyerId,
          sellerId: params.sellerId,
          status: 'PENDING',
          paymentMethod: params.paymentMethod,
          currency: CURRENCY,
          totalAmountKobo: quote.totalAmountKobo,
          deliveryLga: params.deliveryLga,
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
   * List orders visible to the acting user (orders they bought or sold), newest
   * first, with optional `orderType` and `status` filters. Each order includes
   * its item snapshots and NGN totals.
   */
  async listOrders(actorId: string, query: ListOrdersQuery = {}): Promise<OrderResponse[]> {
    const db = getDb();
    const rows = await db
      .select()
      .from(orders)
      .where(
        and(
          or(eq(orders.buyerId, actorId), eq(orders.sellerId, actorId)),
          query.orderType === undefined ? undefined : eq(orders.orderType, query.orderType),
          query.status === undefined ? undefined : eq(orders.status, query.status),
        ),
      )
      .orderBy(desc(orders.createdAt), desc(orders.id));

    if (rows.length === 0) {
      return [];
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(
        inArray(
          orderItems.orderId,
          rows.map((order) => order.id),
        ),
      )
      .orderBy(asc(orderItems.id));
    const itemsByOrderId = groupOrderItemsByOrderId(items);

    return rows.map((order) => toOrderResponse(order, itemsByOrderId.get(order.id) ?? []));
  }

  /**
   * Fetch one order with its items and NGN totals. Only the buyer or seller on
   * the order may read it; unrelated authenticated users get `403`.
   */
  async getOrder(orderId: string, actorId: string): Promise<OrderResponse> {
    const db = getDb();
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);

    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.buyerId !== actorId && order.sellerId !== actorId) {
      throw new ForbiddenException('Only the order buyer or seller may view this order');
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.id));

    return toOrderResponse(order, items);
  }

  /**
   * Transition a WHOLESALE or RETAIL order status inside one PostgreSQL
   * transaction. Locks the order row (and guards the status update with `WHERE
   * status = current`) so cancel stock restoration and wholesale delivery
   * child-batch spawning happen exactly once. Retail delivery has no child
   * batches: end users never become stock owners.
   */
  async updateStatus(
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

      let transition: ReturnType<typeof resolveOrderStatusTransition>;
      try {
        transition = resolveOrderStatusTransition({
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
        if (order.orderType !== 'WHOLESALE') {
          throw new ConflictException('Only wholesale deliveries spawn child batches');
        }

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
