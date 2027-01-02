import { Module } from '@nestjs/common';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { ProductsController } from './products.controller';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductsRepository, TemperatureLogsRepository],
  exports: [ProductsService, ProductsRepository],
})
export class ProductsModule {}
