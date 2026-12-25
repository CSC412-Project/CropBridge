import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { expiringAlertsSchema } from './alerts.docs';
import { AlertsService } from './alerts.service';
import type { ExpiringAlertsResponse } from './alerts.util';

@ApiTags('alerts')
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get('expiring')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'In-app expiry badge for the authenticated FARMER/DISTRIBUTOR: counts plus in-stock EXPIRING_SOON and EXPIRED batches (computed on read)',
  })
  @ApiOkResponse({
    description:
      'Raw JSON { expiringSoonCount, expiredCount, expiringSoon, expired } computed on read from the owner in-stock batches',
    schema: expiringAlertsSchema,
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires FARMER or DISTRIBUTOR role' })
  listExpiring(@CurrentUser() currentUser: PublicUser): Promise<ExpiringAlertsResponse> {
    return this.alertsService.listExpiring(currentUser.id);
  }
}
