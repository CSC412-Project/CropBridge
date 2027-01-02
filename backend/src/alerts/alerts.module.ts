import { Module } from '@nestjs/common';
import { TemperatureLogsRepository } from '../batches/temperature-logs.repository';
import { AlertsController } from './alerts.controller';
import { AlertsRepository } from './alerts.repository';
import { AlertsService } from './alerts.service';

@Module({
  controllers: [AlertsController],
  providers: [AlertsService, AlertsRepository, TemperatureLogsRepository],
  exports: [AlertsService],
})
export class AlertsModule {}
