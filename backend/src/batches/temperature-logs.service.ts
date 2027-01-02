import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { ProductsRepository } from '../products/products.repository';
import type { UserRole } from '../db/schema';
import { BatchesRepository } from './batches.repository';
import type { CreateTemperatureLogInput } from './temperature-log.schemas';
import { TemperatureLogsRepository } from './temperature-logs.repository';
import {
  isTemperatureBreach,
  resolveSafeTemperatureRange,
  toTemperatureLogResponse,
  type StorageCondition,
  type TemperatureLogResponse,
} from './temperature-logs.util';

export interface TemperatureLogActor {
  id: string;
  role: UserRole;
}

@Injectable()
export class TemperatureLogsService {
  constructor(
    private readonly temperatureLogsRepository: TemperatureLogsRepository = new TemperatureLogsRepository(),
    private readonly batchesRepository: BatchesRepository = new BatchesRepository(),
    private readonly productsRepository: ProductsRepository = new ProductsRepository(),
    private readonly auditService: AuditService = new AuditService(),
  ) {}

  /**
   * Record a manual temperature reading for a batch. Only the batch owner or an
   * ADMIN may log readings; temperature breach is computed server-side and
   * audited when a breach occurs.
   */
  async create(
    batchId: string,
    actor: TemperatureLogActor,
    input: CreateTemperatureLogInput,
  ): Promise<TemperatureLogResponse> {
    const batch = await this.batchesRepository.findById(batchId);
    if (!batch) {
      throw new NotFoundException('Batch not found');
    }
    if (actor.role !== 'ADMIN' && batch.ownerId !== actor.id) {
      throw new ForbiddenException('Only the batch owner or an ADMIN may record temperature logs');
    }

    const product = await this.productsRepository.findById(batch.productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const range = resolveSafeTemperatureRange(
      input.storageCondition,
      product.safeTempMinC,
      product.safeTempMaxC,
    );
    const temperatureBreach = isTemperatureBreach(input.recordedTempC, range);
    const now = new Date();
    const created = await this.temperatureLogsRepository.insert({
      batchId: batch.id,
      recordedBy: actor.id,
      recordedTempC: input.recordedTempC,
      storageCondition: input.storageCondition,
      temperatureBreach,
      note: input.note ?? null,
      recordedAt: input.recordedAt ?? now,
      createdAt: now,
    });
    if (!created) {
      throw new Error('Failed to record temperature log');
    }

    if (temperatureBreach) {
      await this.auditService.log({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'TEMP_BREACH_LOGGED',
        entityType: 'batch',
        entityId: batch.id,
        metadata: {
          temperatureLogId: created.id,
          recordedTempC: input.recordedTempC,
          storageCondition: input.storageCondition,
          safeTempMinC: range.minC,
          safeTempMaxC: range.maxC,
          temperatureBreach: true,
        },
      });
    }

    return toTemperatureLogResponse(created, range);
  }

  /**
   * List temperature logs for a batch. Accessible to the batch owner, any buyer
   * or seller on an order containing the batch, or an ADMIN.
   */
  async list(batchId: string, actor: TemperatureLogActor): Promise<TemperatureLogResponse[]> {
    const batch = await this.batchesRepository.findById(batchId);
    if (!batch) {
      throw new NotFoundException('Batch not found');
    }

    const isOwner = batch.ownerId === actor.id;
    const isAdmin = actor.role === 'ADMIN';
    if (!isOwner && !isAdmin) {
      const isParticipant = await this.temperatureLogsRepository.hasOrderParticipation(
        actor.id,
        batch.id,
      );
      if (!isParticipant) {
        throw new ForbiddenException(
          'Only the batch owner, an order participant, or an ADMIN may view temperature logs',
        );
      }
    }

    const product = await this.productsRepository.findById(batch.productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const logs = await this.temperatureLogsRepository.findByBatchId(batch.id);
    return logs.map((log) => {
      const range = resolveSafeTemperatureRange(
        log.storageCondition as StorageCondition,
        product.safeTempMinC,
        product.safeTempMaxC,
      );
      return toTemperatureLogResponse(log, range);
    });
  }
}
