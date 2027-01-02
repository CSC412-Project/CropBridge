import { Module } from '@nestjs/common';
import { DistributorsController } from './distributors.controller';
import { DistributorProfilesRepository } from './distributor-profiles.repository';
import { DistributorProfilesService } from './distributor-profiles.service';

@Module({
  controllers: [DistributorsController],
  providers: [DistributorProfilesRepository, DistributorProfilesService],
  exports: [DistributorProfilesRepository, DistributorProfilesService],
})
export class DistributorsModule {}
