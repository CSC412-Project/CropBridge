import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  listVerifiedDistributorsQuerySchema,
  type ListVerifiedDistributorsQuery,
} from './distributor-profile.schemas';
import { DistributorProfilesService } from './distributor-profiles.service';
import { verifiedDistributorListSchema } from './distributors.docs';
import type { VerifiedDistributorResponse } from './distributors.util';

@ApiTags('distributors')
@Controller('distributors')
export class VerifiedDistributorsController {
  constructor(private readonly profilesService: DistributorProfilesService) {}

  @Get('verified')
  @ApiOperation({
    summary:
      'List verified distributors with public-safe business fields, optionally filtered by Akwa Ibom LGA coverage',
  })
  @ApiQuery({
    name: 'lga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter to verified distributors covering or based in one Akwa Ibom LGA',
  })
  @ApiOkResponse({
    description:
      'Raw JSON array of verified distributors (userId, businessName, lga, coverageLgas, storageCapacity only)',
    schema: { type: 'array', items: verifiedDistributorListSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  listVerified(
    @Query(new ZodValidationPipe(listVerifiedDistributorsQuerySchema))
    query: ListVerifiedDistributorsQuery,
  ): Promise<VerifiedDistributorResponse[]> {
    return this.profilesService.listVerified(query.lga);
  }
}
