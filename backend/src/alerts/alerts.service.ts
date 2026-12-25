import { Injectable } from '@nestjs/common';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { AlertsRepository } from './alerts.repository';
import { buildExpiringAlerts, type ExpiringAlertsResponse } from './alerts.util';

@Injectable()
export class AlertsService {
  constructor(private readonly alertsRepository: AlertsRepository = new AlertsRepository()) {}

  /**
   * Compute in-app expiry alerts for the authenticated FARMER/DISTRIBUTOR from
   * their in-stock batches. Freshness is computed on read; no cron or messages.
   */
  async listExpiring(ownerId: string): Promise<ExpiringAlertsResponse> {
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const rows = await this.alertsRepository.findInStockByOwner(ownerId);

    return buildExpiringAlerts(rows, { now, thresholds });
  }
}
