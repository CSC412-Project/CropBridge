import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt } from 'drizzle-orm';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { getDb } from '../db';
import { batches, products } from '../db/schema';
import { buildExpiringAlerts, type ExpiringAlertsResponse } from './alerts.util';

@Injectable()
export class AlertsService {
  /**
   * Compute in-app expiry alerts for the authenticated FARMER/DISTRIBUTOR from
   * their in-stock batches. Freshness is computed on read; no cron or messages.
   */
  async listExpiring(ownerId: string): Promise<ExpiringAlertsResponse> {
    const db = getDb();
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const rows = await db
      .select({
        batch: batches,
        productName: products.name,
        productLocalName: products.localName,
      })
      .from(batches)
      .innerJoin(products, eq(batches.productId, products.id))
      .where(and(eq(batches.ownerId, ownerId), gt(batches.quantityAvailable, 0)))
      .orderBy(asc(batches.expiresAt), asc(batches.id));

    return buildExpiringAlerts(rows, { now, thresholds });
  }
}
