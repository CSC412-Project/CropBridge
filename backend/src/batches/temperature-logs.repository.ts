import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import {
  batchTemperatureLogs,
  orderItems,
  orders,
  type BatchTemperatureLog,
  type NewBatchTemperatureLog,
} from '../db/schema';

/** Persistence access for manual batch temperature logs and participation checks. */
@Injectable()
export class TemperatureLogsRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findByBatchId(batchId: string): Promise<BatchTemperatureLog[]> {
    return this.database.db
      .select()
      .from(batchTemperatureLogs)
      .where(eq(batchTemperatureLogs.batchId, batchId))
      .orderBy(desc(batchTemperatureLogs.recordedAt), desc(batchTemperatureLogs.createdAt));
  }

  async insert(values: NewBatchTemperatureLog): Promise<BatchTemperatureLog | undefined> {
    const [created] = await this.database.db
      .insert(batchTemperatureLogs)
      .values(values)
      .returning();
    return created;
  }

  /**
   * Count recent breached logs per batch. Used to escalate spoilage risk on
   * read for batches and in-app alerts.
   */
  async findRecentBreachCountsByBatchIds(
    batchIds: readonly string[],
    since: Date,
  ): Promise<Map<string, number>> {
    if (batchIds.length === 0) {
      return new Map();
    }

    const rows = await this.database.db
      .select({
        batchId: batchTemperatureLogs.batchId,
        breachCount: sql<number>`count(*)::int`,
      })
      .from(batchTemperatureLogs)
      .where(
        and(
          inArray(batchTemperatureLogs.batchId, [...batchIds]),
          eq(batchTemperatureLogs.temperatureBreach, true),
          gte(batchTemperatureLogs.recordedAt, since),
        ),
      )
      .groupBy(batchTemperatureLogs.batchId)
      .orderBy(asc(batchTemperatureLogs.batchId));

    return new Map(rows.map((row) => [row.batchId, Number(row.breachCount)]));
  }

  /** True when the user is a buyer or seller on any order containing this batch. */
  async hasOrderParticipation(userId: string, batchId: string): Promise<boolean> {
    const [row] = await this.database.db
      .select({ id: orderItems.id })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orderItems.batchId, batchId),
          or(eq(orders.buyerId, userId), eq(orders.sellerId, userId)),
        ),
      )
      .limit(1);
    return Boolean(row);
  }
}
