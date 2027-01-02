import { Module } from '@nestjs/common';
import { DistributorsController } from './distributors.controller';
import { DistributorProfilesRepository } from './distributor-profiles.repository';
import { DistributorProfilesService } from './distributor-profiles.service';
import { VerifiedDistributorsController } from './verified-distributors.controller';

@Module({
  controllers: [DistributorsController, VerifiedDistributorsController],
  providers: [DistributorProfilesRepository, DistributorProfilesService],
  exports: [DistributorProfilesRepository, DistributorProfilesService],
})
export class DistributorsModule {}
