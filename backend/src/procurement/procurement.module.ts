import { Module } from '@nestjs/common';
import { BatchesModule } from '../batches/batches.module';
import { DistributorsModule } from '../distributors/distributors.module';
import { ProcurementController } from './procurement.controller';
import { ProcurementRepository } from './procurement.repository';
import { ProcurementService } from './procurement.service';

@Module({
  imports: [BatchesModule, DistributorsModule],
  controllers: [ProcurementController],
  providers: [ProcurementService, ProcurementRepository],
})
export class ProcurementModule {}
