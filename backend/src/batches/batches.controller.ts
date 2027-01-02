import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { computeTransitAssessment, type TransitAssessment } from '../common/transit-matrix';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  batchIdParamSchema,
  createBatchSchema,
  listMarketplaceBatchesQuerySchema,
  updateBatchSchema,
  type BatchIdParam,
  type CreateBatchInput,
  type ListMarketplaceBatchesQuery,
  type UpdateBatchInput,
} from './batch.schemas';
import {
  batchSchema,
  createBatchBodySchema,
  marketplaceBatchSchema,
  traceabilitySchema,
  updateBatchBodySchema,
} from './batches.docs';
import { BatchesService } from './batches.service';
import type { BatchResponse, MarketplaceBatchResponse, TraceabilityResponse } from './batches.util';
import {
  createTemperatureLogSchema,
  type CreateTemperatureLogInput,
} from './temperature-log.schemas';
import { createTemperatureLogBodySchema, temperatureLogSchema } from './temperature-logs.docs';
import { TemperatureLogsService } from './temperature-logs.service';
import type { TemperatureLogResponse } from './temperature-logs.util';

@ApiTags('batches')
@Controller('batches')
export class BatchesController {
  constructor(
    private readonly batchesService: BatchesService,
    @Optional() private readonly temperatureLogsService?: TemperatureLogsService,
  ) {}

  @Post()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Create a perishable batch (FARMER only) with NGN unitPrice converted to kobo',
  })
  @ApiBody({ schema: createBatchBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON created batch with computed freshness',
    schema: batchSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires FARMER role' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  create(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createBatchSchema)) body: CreateBatchInput,
  ): Promise<BatchResponse> {
    return this.batchesService.create(currentUser.id, body, currentUser.role);
  }

  @Get('mine')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'List all batches owned by the authenticated user (FRESH, EXPIRING_SOON and EXPIRED)',
  })
  @ApiOkResponse({
    description: 'Raw JSON array of owned batches including expired history',
    schema: { type: 'array', items: batchSchema },
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  listMine(@CurrentUser() currentUser: PublicUser): Promise<BatchResponse[]> {
    return this.batchesService.listMine(currentUser.id);
  }

  @Get('wholesale')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('DISTRIBUTOR')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Browse buyable farmer-owned wholesale batches in FEFO order (non-expired, in-stock; DISTRIBUTOR only)',
  })
  @ApiQuery({
    name: 'productId',
    required: false,
    type: String,
    description: 'Filter to batches of one product UUID',
  })
  @ApiQuery({
    name: 'lga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter to one Akwa Ibom LGA',
  })
  @ApiQuery({
    name: 'lgas',
    required: false,
    type: String,
    description: 'Comma-separated list of Akwa Ibom LGAs (e.g. Uyo,Ikot Ekpene)',
  })
  @ApiQuery({
    name: 'storageNeeds',
    required: false,
    enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'],
    description: 'Filter by batch storage requirement',
  })
  @ApiQuery({
    name: 'minQuantity',
    required: false,
    type: Number,
    description: 'Filter to batches with at least this quantity available',
  })
  @ApiQuery({
    name: 'spoilageRisk',
    required: false,
    enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EXPIRED'],
    description: 'Filter by computed spoilage risk',
  })
  @ApiQuery({
    name: 'expiringSoon',
    required: false,
    type: Boolean,
    description: 'true = only EXPIRING_SOON batches; false = only FRESH batches',
  })
  @ApiQuery({
    name: 'heritage',
    required: false,
    type: Boolean,
    description: 'Filter by the product isHeritage flag',
  })
  @ApiOkResponse({
    description: 'Raw JSON array of buyable wholesale batches sorted FEFO (expiresAt ASC)',
    schema: { type: 'array', items: marketplaceBatchSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires DISTRIBUTOR role' })
  listWholesale(
    @Query(new ZodValidationPipe(listMarketplaceBatchesQuerySchema))
    query: ListMarketplaceBatchesQuery,
  ): Promise<MarketplaceBatchResponse[]> {
    return this.batchesService.listWholesale(query);
  }

  @Get('retail')
  @ApiOperation({
    summary:
      'Browse buyable distributor-owned retail batches in FEFO order (non-expired, in-stock; public)',
  })
  @ApiQuery({
    name: 'productId',
    required: false,
    type: String,
    description: 'Filter to batches of one product UUID',
  })
  @ApiQuery({
    name: 'lga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter to one Akwa Ibom LGA',
  })
  @ApiQuery({
    name: 'expiringSoon',
    required: false,
    type: Boolean,
    description: 'true = only EXPIRING_SOON batches; false = only FRESH batches',
  })
  @ApiQuery({
    name: 'heritage',
    required: false,
    type: Boolean,
    description: 'Filter by the product isHeritage flag',
  })
  @ApiQuery({
    name: 'destinationLga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter to one Akwa Ibom LGA for transit assessment',
  })
  @ApiOkResponse({
    description: 'Raw JSON array of buyable retail batches sorted FEFO (expiresAt ASC)',
    schema: { type: 'array', items: marketplaceBatchSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  listRetail(
    @Query(new ZodValidationPipe(listMarketplaceBatchesQuerySchema))
    query: ListMarketplaceBatchesQuery,
  ): Promise<MarketplaceBatchResponse[]> {
    return this.batchesService.listRetail(query);
  }

  @Get('dispatch-queue')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'List own batches for dispatch sorted by priority then FEFO (FARMER / DISTRIBUTOR only)',
  })
  @ApiOkResponse({
    description:
      'Raw JSON array of batches sorted by dispatchPriority then expiresAt ASC, each with optional transitAssessment',
    schema: { type: 'array', items: marketplaceBatchSchema },
  })
  @ApiQuery({
    name: 'destinationLga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Destination LGA for transit assessment enrichment',
  })
  @ApiOkResponse({
    description:
      'Raw JSON array of batches sorted by dispatchPriority then expiresAt ASC, each with optional transitAssessment',
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Requires FARMER or DISTRIBUTOR role' })
  dispatchQueue(
    @CurrentUser() currentUser: PublicUser,
    @Query(new ZodValidationPipe(listMarketplaceBatchesQuerySchema))
    query: ListMarketplaceBatchesQuery,
  ): Promise<(MarketplaceBatchResponse & { transitAssessment?: TransitAssessment })[] | never> {
    const destinationLga = query.destinationLga;
    return this.batchesService.listDispatchQueue(currentUser.id, destinationLga);
  }

  @Patch(':id')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary: 'Update unit price and/or quantity on an owned batch (never shelf-life dates)',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ schema: updateBatchBodySchema })
  @ApiOkResponse({
    description: 'Raw JSON updated batch with computed freshness',
    schema: batchSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Only the batch owner may update it' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  update(
    @Param(new ZodValidationPipe(batchIdParamSchema)) params: BatchIdParam,
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateBatchSchema)) body: UpdateBatchInput,
  ): Promise<BatchResponse> {
    return this.batchesService.update(params.id, currentUser.id, body, currentUser.role);
  }

  @Post(':id/temperature-logs')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('FARMER', 'DISTRIBUTOR', 'ADMIN')
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'Manually record a cold-chain temperature reading for a batch (batch owner or ADMIN only; computes breach server-side)',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiBody({ schema: createTemperatureLogBodySchema })
  @ApiCreatedResponse({
    description: 'Raw JSON created temperature log with computed breach status and safe range',
    schema: temperatureLogSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Only the batch owner or an ADMIN may record logs' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  createTemperatureLog(
    @Param(new ZodValidationPipe(batchIdParamSchema)) params: BatchIdParam,
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(createTemperatureLogSchema)) body: CreateTemperatureLogInput,
  ): Promise<TemperatureLogResponse> {
    if (!this.temperatureLogsService) {
      throw new Error('TemperatureLogsService is not available');
    }
    return this.temperatureLogsService.create(
      params.id,
      { id: currentUser.id, role: currentUser.role },
      body,
    );
  }

  @Get(':id/temperature-logs')
  @UseGuards(AuthGuard)
  @ApiCookieAuth('better-auth.session_token')
  @ApiOperation({
    summary:
      'List temperature logs for a batch (batch owner, any order participant, or ADMIN only)',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({
    description: 'Raw JSON array of manual temperature logs newest first',
    schema: { type: 'array', items: temperatureLogSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Not the batch owner, order participant, or ADMIN' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  listTemperatureLogs(
    @Param(new ZodValidationPipe(batchIdParamSchema)) params: BatchIdParam,
    @CurrentUser() currentUser: PublicUser,
  ): Promise<TemperatureLogResponse[]> {
    if (!this.temperatureLogsService) {
      throw new Error('TemperatureLogsService is not available');
    }
    return this.temperatureLogsService.list(params.id, {
      id: currentUser.id,
      role: currentUser.role,
    });
  }

  @Get(':id/traceability')
  @ApiOperation({
    summary:
      'Trace a batch back through sourceBatchId to the originating farmer, LGA and untouched harvestedAt/expiresAt',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({
    description:
      'Raw JSON traceability chain (origin first) with originating farmer/LGA and original shelf-life timestamps',
    schema: traceabilitySchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  getTraceability(
    @Param(new ZodValidationPipe(batchIdParamSchema)) params: BatchIdParam,
  ): Promise<TraceabilityResponse> {
    return this.batchesService.getTraceability(params.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a batch with computed freshness and sourceBatchId' })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOkResponse({ description: 'Raw JSON batch', schema: batchSchema })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiNotFoundResponse({ description: 'Batch not found' })
  getById(
    @Param(new ZodValidationPipe(batchIdParamSchema)) params: BatchIdParam,
  ): Promise<BatchResponse> {
    return this.batchesService.getById(params.id);
  }
}
