import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { FarmersModule } from '../farmers/farmers.module';
import { BatchesController } from './batches.controller';
import { BatchesRepository } from './batches.repository';
import { BatchesService } from './batches.service';
import { TemperatureLogsRepository } from './temperature-logs.repository';
import { TemperatureLogsService } from './temperature-logs.service';

@Module({
  imports: [ProductsModule, FarmersModule],
  controllers: [BatchesController],
  providers: [BatchesService, BatchesRepository, TemperatureLogsService, TemperatureLogsRepository],
  exports: [BatchesService, TemperatureLogsService, TemperatureLogsRepository],
})
export class BatchesModule {}
