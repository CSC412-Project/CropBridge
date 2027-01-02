import { Injectable } from '@nestjs/common';
import {
  resolveFreshnessThresholds,
  resolveRecentBreachWindowStart,
} from '../batches/freshness.util';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { DistributorProfilesRepository } from '../distributors/distributor-profiles.repository';
import type { CreateProcurementMatchInput } from './procurement.schemas';
import { ProcurementRepository } from './procurement.repository';
import { buildProcurementPlan, type ProcurementMatchResponse } from './procurement.util';

export interface ProcurementActor {
  id: string;
  lga: string;
}

@Injectable()
export class ProcurementService {
  constructor(
    private readonly procurementRepository: ProcurementRepository = new ProcurementRepository(),
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
    private readonly distributorProfilesRepository: DistributorProfilesRepository = new DistributorProfilesRepository(),
  ) {}

  /**
   * Compute a read-only multi-farmer FEFO allocation plan. Never mutates stock
   * or creates orders; `targetLgas` defaults to the distributor's coverage
   * LGAs plus their home LGA.
   */
  async match(
    distributor: ProcurementActor,
    input: CreateProcurementMatchInput,
  ): Promise<ProcurementMatchResponse> {
    const profile = await this.distributorProfilesRepository.findByUserId(distributor.id);
    const coverageLgas = profile?.coverageLgas ?? [];
    const targetLgas = input.targetLgas ?? [...new Set([...coverageLgas, distributor.lga])];

    const now = new Date();
    const rows = await this.procurementRepository.findVerifiedFarmerCandidates(
      input.productId,
      now,
    );
    const thresholds = resolveFreshnessThresholds();
    const temperatureBreachCounts =
      await this.temperatureLogsRepository.findRecentBreachCountsByBatchIds(
        rows.map((row) => row.batch.id),
        resolveRecentBreachWindowStart(now),
      );

    return buildProcurementPlan(rows, {
      productId: input.productId,
      quantityNeeded: input.quantityNeeded,
      targetLgas,
      distributorLga: distributor.lga,
      coverageLgas,
      maxUnitPrice: input.maxUnitPrice,
      requiredStorage: input.requiredStorage,
      now,
      thresholds,
      temperatureBreachCounts,
    });
  }
}
