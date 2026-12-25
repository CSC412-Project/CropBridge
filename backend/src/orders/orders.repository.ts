import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  batches,
  orderItems,
  orders,
  user,
  type Batch,
  type NewBatch,
  type NewOrder,
  type NewOrderItem,
  type Order,
  type OrderItem,
  type OrderStatus,
  type UserRole,
} from '../db/schema';
import type { ListOrdersQuery } from './order.schemas';

/** User identity fields needed while orchestrating transactional order flows. */
export interface OrderActorIdentity {
  id: string;
  role: UserRole;
  lga: string;
}

export interface UpdateOrderStatusInput {
  orderId: string;
  currentStatus: OrderStatus;
  nextStatus: OrderStatus;
  updatedAt: Date;
}

/**
 * Transaction-scoped persistence operations. The service owns the business
 * rules; this scope only reads/locks/writes rows on the active transaction.
 */
export interface OrdersTransactionScope {
  findUserById(userId: string): Promise<OrderActorIdentity | undefined>;
  lockOrderById(orderId: string): Promise<Order | undefined>;
  lockBatchesByIds(batchIds: readonly string[]): Promise<Batch[]>;
  findBatchesByIds(batchIds: readonly string[]): Promise<Batch[]>;
  findOrderItemsByOrderId(orderId: string): Promise<OrderItem[]>;
  decrementBatchQuantity(batchId: string, quantity: number, updatedAt: Date): Promise<void>;
  restoreBatchQuantity(batchId: string, quantity: number, updatedAt: Date): Promise<void>;
  insertOrder(values: NewOrder): Promise<Order | undefined>;
  insertOrderItems(values: readonly NewOrderItem[]): Promise<OrderItem[]>;
  insertBatches(values: readonly NewBatch[]): Promise<void>;
  updateOrderStatusIfCurrent(input: UpdateOrderStatusInput): Promise<Order | undefined>;
}

/** Persistence access for orders, order items and transactional stock moves. */
@Injectable()
export class OrdersRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  /**
   * Run order business work inside one PostgreSQL transaction. All reads and
   * writes go through the scoped persistence operations on that transaction.
   */
  async withTransaction<T>(work: (scope: OrdersTransactionScope) => Promise<T>): Promise<T> {
    return this.database.db.transaction(async (tx) => {
      const scope: OrdersTransactionScope = {
        async findUserById(userId) {
          const [actor] = await tx
            .select({ id: user.id, role: user.role, lga: user.lga })
            .from(user)
            .where(eq(user.id, userId))
            .limit(1);
          return actor;
        },

        async lockOrderById(orderId) {
          const [order] = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, orderId))
            .for('update');
          return order;
        },

        async lockBatchesByIds(batchIds) {
          if (batchIds.length === 0) {
            return [];
          }
          return tx
            .select()
            .from(batches)
            .where(inArray(batches.id, [...batchIds]))
            .orderBy(asc(batches.id))
            .for('update');
        },

        async findBatchesByIds(batchIds) {
          if (batchIds.length === 0) {
            return [];
          }
          return tx
            .select()
            .from(batches)
            .where(inArray(batches.id, [...batchIds]))
            .orderBy(asc(batches.id));
        },

        async findOrderItemsByOrderId(orderId) {
          return tx
            .select()
            .from(orderItems)
            .where(eq(orderItems.orderId, orderId))
            .orderBy(asc(orderItems.id));
        },

        async decrementBatchQuantity(batchId, quantity, updatedAt) {
          await tx
            .update(batches)
            .set({
              quantityAvailable: sql`${batches.quantityAvailable} - ${quantity}`,
              updatedAt,
            })
            .where(eq(batches.id, batchId));
        },

        async restoreBatchQuantity(batchId, quantity, updatedAt) {
          await tx
            .update(batches)
            .set({
              quantityAvailable: sql`${batches.quantityAvailable} + ${quantity}`,
              updatedAt,
            })
            .where(eq(batches.id, batchId));
        },

        async insertOrder(values) {
          const [order] = await tx.insert(orders).values(values).returning();
          return order;
        },

        async insertOrderItems(values) {
          return tx
            .insert(orderItems)
            .values([...values])
            .returning();
        },

        async insertBatches(values) {
          if (values.length === 0) {
            return;
          }
          await tx.insert(batches).values([...values]);
        },

        async updateOrderStatusIfCurrent(input) {
          const [updated] = await tx
            .update(orders)
            .set({ status: input.nextStatus, updatedAt: input.updatedAt })
            .where(and(eq(orders.id, input.orderId), eq(orders.status, input.currentStatus)))
            .returning();
          return updated;
        },
      };

      return work(scope);
    });
  }

  async findOrdersForUser(actorId: string, query: ListOrdersQuery): Promise<Order[]> {
    return this.database.db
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
  }

  async findOrderItemsByOrderIds(orderIds: readonly string[]): Promise<OrderItem[]> {
    if (orderIds.length === 0) {
      return [];
    }
    return this.database.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, [...orderIds]))
      .orderBy(asc(orderItems.id));
  }

  async findOrderById(orderId: string): Promise<Order | undefined> {
    const [order] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    return order;
  }

  async findOrderItemsByOrderId(orderId: string): Promise<OrderItem[]> {
    return this.database.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.id));
  }
}
