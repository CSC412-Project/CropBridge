import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { batches, products } from '../db/schema';
import type { AlertBatchRow } from './alerts.util';

/** Persistence access for in-app expiry alert candidate batches. */
@Injectable()
export class AlertsRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async findInStockByOwner(ownerId: string): Promise<AlertBatchRow[]> {
    return this.database.db
      .select({
        batch: batches,
        productName: products.name,
        productLocalName: products.localName,
      })
      .from(batches)
      .innerJoin(products, eq(batches.productId, products.id))
      .where(and(eq(batches.ownerId, ownerId), gt(batches.quantityAvailable, 0)))
      .orderBy(asc(batches.expiresAt), asc(batches.id));
  }
}
