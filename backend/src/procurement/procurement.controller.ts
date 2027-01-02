import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import { procurementMatchBodySchema, procurementMatchResponseSchema } from './procurement.docs';
import {
  createProcurementMatchSchema,
  type CreateProcurementMatchInput,
} from './procurement.schemas';
import { ProcurementService } from './procurement.service';
import type { ProcurementMatchResponse } from './procurement.util';

@ApiTags('procurement')
@Controller('procurement')
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Post('match')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('DISTRIBUTOR')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Compute a read-only multi-farmer FEFO wholesale allocation plan (DISTRIBUTOR only)',
  })
  @ApiBody({ schema: procurementMatchBodySchema })
  @ApiCreatedResponse({
    description:
      'Raw JSON allocation plan with requested/allocated quantities, NGN total and FEFO allocations',
    schema: procurementMatchResponseSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires DISTRIBUTOR role' })
  match(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createProcurementMatchSchema))
    body: CreateProcurementMatchInput,
  ): Promise<ProcurementMatchResponse> {
    return this.procurementService.match({ id: currentUser.id, lga: currentUser.lga }, body);
  }
}
