import { Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  batches,
  cartItems,
  distributorProfiles,
  orderItems,
  orders,
  orderStatusEvents,
  products,
  user,
  type Batch,
  type CartItem,
  type NewOrder,
  type NewOrderItem,
  type NewOrderStatusEvent,
  type Order,
  type OrderItem,
  type OrderStatusEvent,
  type UserRole,
} from '../db/schema';
import type { CartPreviewRow } from './cart.util';

const previewSelection = {
  cartItem: cartItems,
  batch: batches,
  product: {
    id: products.id,
    name: products.name,
    localName: products.localName,
    category: products.category,
    imageUrl: products.imageUrl,
  },
  distributor: {
    id: user.id,
    name: user.name,
    lga: user.lga,
    role: user.role,
    isSuspended: user.isSuspended,
    businessName: distributorProfiles.businessName,
    verificationStatus: distributorProfiles.verificationStatus,
    storageCapacity: distributorProfiles.storageCapacity,
  },
};

export interface CartBatchOwnerInfo {
  batch: Batch;
  ownerId: string;
  ownerRole: UserRole;
}

export interface CartTransactionScope {
  lockCartItemsByUserId(userId: string): Promise<CartItem[]>;
  lockBatchesByIds(batchIds: readonly string[]): Promise<Batch[]>;
  findPreviewRowsByUserId(userId: string): Promise<CartPreviewRow[]>;
  decrementBatchQuantity(
    batchId: string,
    quantity: number,
    updatedAt: Date,
  ): Promise<Batch | undefined>;
  insertOrder(values: NewOrder): Promise<Order | undefined>;
  insertOrderItems(values: readonly NewOrderItem[]): Promise<OrderItem[]>;
  insertOrderStatusEvent(values: NewOrderStatusEvent): Promise<OrderStatusEvent | undefined>;
  deleteCartItemsByIds(userId: string, ids: readonly string[]): Promise<number>;
}

/** Persistence access for persistent customer carts and transactional checkout. */
@Injectable()
export class CartRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findBatchOwnerInfo(batchId: string): Promise<CartBatchOwnerInfo | undefined> {
    const [row] = await this.database.db
      .select({
        batch: batches,
        ownerId: user.id,
        ownerRole: user.role,
      })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .where(eq(batches.id, batchId))
      .limit(1);
    return row;
  }

  async findPreviewRowsByUserId(userId: string): Promise<CartPreviewRow[]> {
    const rows = await this.database.db
      .select(previewSelection)
      .from(cartItems)
      .innerJoin(batches, eq(cartItems.batchId, batches.id))
      .innerJoin(products, eq(batches.productId, products.id))
      .innerJoin(user, eq(batches.ownerId, user.id))
      .leftJoin(distributorProfiles, eq(distributorProfiles.userId, user.id))
      .where(eq(cartItems.userId, userId))
      .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
    return rows as CartPreviewRow[];
  }

  async findCartItem(userId: string, batchId: string): Promise<CartItem | undefined> {
    const [row] = await this.database.db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.batchId, batchId)))
      .limit(1);
    return row;
  }

  async addOrIncrementCartItem(
    userId: string,
    batchId: string,
    quantity: number,
    now: Date,
  ): Promise<CartItem | undefined> {
    const [row] = await this.database.db
      .insert(cartItems)
      .values({
        userId,
        batchId,
        quantity,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.batchId],
        set: {
          quantity: sql`${cartItems.quantity} + ${quantity}`,
          updatedAt: now,
        },
      })
      .returning();
    return row;
  }

  async updateCartItemQuantity(
    userId: string,
    batchId: string,
    quantity: number,
    now: Date,
  ): Promise<CartItem | undefined> {
    const [row] = await this.database.db
      .update(cartItems)
      .set({ quantity, updatedAt: now })
      .where(and(eq(cartItems.userId, userId), eq(cartItems.batchId, batchId)))
      .returning();
    return row;
  }

  async deleteCartItem(userId: string, batchId: string): Promise<boolean> {
    const rows = await this.database.db
      .delete(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.batchId, batchId)))
      .returning({ id: cartItems.id });
    return rows.length > 0;
  }

  async deleteAllCartItems(userId: string): Promise<number> {
    const rows = await this.database.db
      .delete(cartItems)
      .where(eq(cartItems.userId, userId))
      .returning({ id: cartItems.id });
    return rows.length;
  }

  async withTransaction<T>(work: (scope: CartTransactionScope) => Promise<T>): Promise<T> {
    return this.database.db.transaction(async (tx) => {
      const scope: CartTransactionScope = {
        async lockCartItemsByUserId(userId) {
          return tx
            .select()
            .from(cartItems)
            .where(eq(cartItems.userId, userId))
            .orderBy(asc(cartItems.createdAt), asc(cartItems.id))
            .for('update');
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

        async findPreviewRowsByUserId(userId) {
          const rows = await tx
            .select(previewSelection)
            .from(cartItems)
            .innerJoin(batches, eq(cartItems.batchId, batches.id))
            .innerJoin(products, eq(batches.productId, products.id))
            .innerJoin(user, eq(batches.ownerId, user.id))
            .leftJoin(distributorProfiles, eq(distributorProfiles.userId, user.id))
            .where(eq(cartItems.userId, userId))
            .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
          return rows as CartPreviewRow[];
        },

        async decrementBatchQuantity(batchId, quantity, updatedAt) {
          const [updated] = await tx
            .update(batches)
            .set({
              quantityAvailable: sql`${batches.quantityAvailable} - ${quantity}`,
              updatedAt,
            })
            .where(and(eq(batches.id, batchId), gte(batches.quantityAvailable, quantity)))
            .returning();
          return updated;
        },

        async insertOrder(values) {
          const [order] = await tx.insert(orders).values(values).returning();
          return order;
        },

        async insertOrderItems(values) {
          if (values.length === 0) {
            return [];
          }
          return tx
            .insert(orderItems)
            .values([...values])
            .returning();
        },

        async insertOrderStatusEvent(values) {
          const [event] = await tx.insert(orderStatusEvents).values(values).returning();
          return event;
        },

        async deleteCartItemsByIds(userId, ids) {
          if (ids.length === 0) {
            return 0;
          }
          const deleted = await tx
            .delete(cartItems)
            .where(and(eq(cartItems.userId, userId), inArray(cartItems.id, [...ids])))
            .returning({ id: cartItems.id });
          return deleted.length;
        },
      };

      return work(scope);
    });
  }
}
