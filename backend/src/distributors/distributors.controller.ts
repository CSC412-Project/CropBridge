import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  createDistributorProfileSchema,
  updateDistributorProfileSchema,
  type CreateDistributorProfileInput,
  type UpdateDistributorProfileInput,
} from './distributor-profile.schemas';
import { DistributorProfilesService } from './distributor-profiles.service';
import {
  createDistributorProfileBodySchema,
  distributorProfileSchema,
  updateDistributorProfileBodySchema,
} from './distributors.docs';

@ApiTags('distributors')
@ApiCookieAuth('better-auth.session_token')
@Controller('distributors')
@UseGuards(AuthGuard, RolesGuard)
@Roles('DISTRIBUTOR')
export class DistributorsController {
  constructor(private readonly profilesService: DistributorProfilesService) {}

  @Post('profile')
  @ApiOperation({ summary: 'Submit a distributor onboarding profile' })
  @ApiBody({ schema: createDistributorProfileBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON distributor profile',
    schema: distributorProfileSchema,
  })
  create(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createDistributorProfileSchema))
    body: CreateDistributorProfileInput,
  ) {
    return this.profilesService.create(currentUser.id, body, currentUser.role);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update the authenticated distributor onboarding profile' })
  @ApiBody({ schema: updateDistributorProfileBodySchema })
  @ApiOkResponse({ description: 'Raw JSON distributor profile', schema: distributorProfileSchema })
  update(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateDistributorProfileSchema))
    body: UpdateDistributorProfileInput,
  ) {
    return this.profilesService.update(currentUser.id, body, currentUser.role);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get the authenticated distributor onboarding profile' })
  @ApiOkResponse({ description: 'Raw JSON distributor profile', schema: distributorProfileSchema })
  get(@CurrentUser() currentUser: PublicUser) {
    return this.profilesService.get(currentUser.id);
  }
}
