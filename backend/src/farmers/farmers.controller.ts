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
  createFarmerProfileSchema,
  updateFarmerProfileSchema,
  type CreateFarmerProfileInput,
  type UpdateFarmerProfileInput,
} from './farmer-profile.schemas';
import { FarmerProfilesService } from './farmer-profiles.service';
import {
  createFarmerProfileBodySchema,
  farmerProfileSchema,
  updateFarmerProfileBodySchema,
} from './farmers.docs';

@ApiTags('farmers')
@ApiCookieAuth('better-auth.session_token')
@Controller('farmers')
@UseGuards(AuthGuard, RolesGuard)
@Roles('FARMER')
export class FarmersController {
  constructor(private readonly profilesService: FarmerProfilesService) {}

  @Post('profile')
  @ApiOperation({ summary: 'Submit a farmer onboarding profile' })
  @ApiBody({ schema: createFarmerProfileBodySchema })
  @ApiCreatedResponse({ description: 'Raw JSON farmer profile', schema: farmerProfileSchema })
  create(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createFarmerProfileSchema)) body: CreateFarmerProfileInput,
  ) {
    return this.profilesService.create(currentUser.id, body, currentUser.role);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update the authenticated farmer onboarding profile' })
  @ApiBody({ schema: updateFarmerProfileBodySchema })
  @ApiOkResponse({ description: 'Raw JSON farmer profile', schema: farmerProfileSchema })
  update(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateFarmerProfileSchema)) body: UpdateFarmerProfileInput,
  ) {
    return this.profilesService.update(currentUser.id, body, currentUser.role);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get the authenticated farmer onboarding profile' })
  @ApiOkResponse({ description: 'Raw JSON farmer profile', schema: farmerProfileSchema })
  get(@CurrentUser() currentUser: PublicUser) {
    return this.profilesService.get(currentUser.id);
  }
}
