import { Module } from '@nestjs/common';
import { FarmersController } from './farmers.controller';
import { FarmerProfilesRepository } from './farmer-profiles.repository';
import { FarmerProfilesService } from './farmer-profiles.service';

@Module({
  controllers: [FarmersController],
  providers: [FarmerProfilesRepository, FarmerProfilesService],
  exports: [FarmerProfilesRepository, FarmerProfilesService],
})
export class FarmersModule {}
