import { Injectable } from '@nestjs/common';
import {
  resolveFreshnessThresholds,
  resolveRecentBreachWindowStart,
} from '../batches/freshness.util';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { AlertsRepository } from './alerts.repository';
import { buildExpiringAlerts, type ExpiringAlertsResponse } from './alerts.util';

@Injectable()
export class AlertsService {
  constructor(
    private readonly alertsRepository: AlertsRepository = new AlertsRepository(),
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
  ) {}

  /**
   * Compute in-app expiry alerts for the authenticated FARMER/DISTRIBUTOR from
   * their in-stock batches. Freshness, spoilage escalation from recent
   * temperature breaches, and badges are computed on read; no cron or messages.
   */
  async listExpiring(ownerId: string): Promise<ExpiringAlertsResponse> {
    const now = new Date();
    const thresholds = resolveFreshnessThresholds();
    const rows = await this.alertsRepository.findInStockByOwner(ownerId);
    const breachCounts = await this.temperatureLogsRepository.findRecentBreachCountsByBatchIds(
      rows.map((row) => row.batch.id),
      resolveRecentBreachWindowStart(now),
    );
    const rowsWithBreaches = rows.map((row) => ({
      ...row,
      temperatureBreachCount: breachCounts.get(row.batch.id) ?? 0,
    }));

    return buildExpiringAlerts(rowsWithBreaches, { now, thresholds });
  }
}
