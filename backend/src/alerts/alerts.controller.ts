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
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { AlertsService } from './alerts.service';
import type { ExpiringAlertsResponse } from './alerts.util';

const alertBatchSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    productName: { type: 'string', example: 'Afang' },
    productLocalName: { type: 'string', nullable: true, example: 'Afang' },
    ownerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'bundle' },
    quantityAvailable: { type: 'integer', example: 25 },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    hoursLeft: { type: 'number', example: 12.5 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    discountPercent: { type: 'number', example: 20 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    isBuyable: { type: 'boolean', example: true },
  },
  required: [
    'id',
    'productId',
    'productName',
    'productLocalName',
    'ownerId',
    'lga',
    'unit',
    'quantityAvailable',
    'harvestedAt',
    'expiresAt',
    'hoursLeft',
    'freshnessStatus',
    'discountPercent',
    'unitPriceKobo',
    'effectiveUnitPriceKobo',
    'unitPrice',
    'effectiveUnitPrice',
    'currency',
    'isBuyable',
  ],
};

const expiringAlertsSchema = {
  type: 'object',
  properties: {
    expiringSoonCount: { type: 'integer', example: 1 },
    expiredCount: { type: 'integer', example: 1 },
    expiringSoon: { type: 'array', items: alertBatchSchema },
    expired: { type: 'array', items: alertBatchSchema },
  },
  required: ['expiringSoonCount', 'expiredCount', 'expiringSoon', 'expired'],
};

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
