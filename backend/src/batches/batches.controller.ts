import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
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
import { BatchesService } from './batches.service';
import type { BatchResponse, MarketplaceBatchResponse, TraceabilityResponse } from './batches.util';

const batchSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    ownerId: { type: 'string' },
    sourceBatchId: { type: 'string', format: 'uuid', nullable: true },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'bundle' },
    quantityAvailable: { type: 'integer', example: 25 },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    hoursLeft: { type: 'number', example: 42.5 },
    freshnessStatus: { type: 'string', enum: ['FRESH', 'EXPIRING_SOON', 'EXPIRED'] },
    discountPercent: { type: 'number', example: 20 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    effectiveUnitPriceKobo: { type: 'integer', example: 200000 },
    unitPrice: { type: 'number', example: 2500 },
    effectiveUnitPrice: { type: 'number', example: 2000 },
    currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
    isBuyable: { type: 'boolean', example: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'id',
    'productId',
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
    'createdAt',
    'updatedAt',
  ],
};

const marketplaceProductSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string', example: 'Afang' },
    localName: { type: 'string', nullable: true, example: 'Afang' },
    category: { type: 'string', example: 'Leafy Vegetables' },
    imageUrl: { type: 'string', nullable: true, example: '/images/products/afang.jpg' },
    isHeritage: { type: 'boolean', example: true },
  },
  required: ['id', 'name', 'localName', 'category', 'imageUrl', 'isHeritage'],
};

const marketplaceBatchSchema = {
  ...batchSchema,
  properties: {
    ...batchSchema.properties,
    ownerName: { type: 'string', example: 'Emmanuel Akpan' },
    product: marketplaceProductSchema,
  },
  required: [...batchSchema.required, 'ownerName', 'product'],
};

const traceabilityStepSchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    ownerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    ownerName: { type: 'string', example: 'Emmanuel Akpan' },
    ownerRole: { type: 'string', enum: ['FARMER', 'DISTRIBUTOR', 'CUSTOMER'], example: 'FARMER' },
    sourceBatchId: { type: 'string', format: 'uuid', nullable: true },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', example: 'basket' },
    quantityAvailable: { type: 'integer', example: 10 },
    unitPriceKobo: { type: 'integer', example: 250000 },
    unitPrice: { type: 'number', example: 2500 },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    createdAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'batchId',
    'productId',
    'ownerId',
    'ownerName',
    'ownerRole',
    'sourceBatchId',
    'lga',
    'unit',
    'quantityAvailable',
    'unitPriceKobo',
    'unitPrice',
    'harvestedAt',
    'expiresAt',
    'createdAt',
  ],
};

const traceabilitySchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    productName: { type: 'string', example: 'Cocoyam' },
    productLocalName: { type: 'string', nullable: true, example: 'Ede' },
    originBatchId: { type: 'string', format: 'uuid' },
    originFarmerId: { type: 'string', example: 'seed-user-farmer-uyo' },
    originFarmerName: { type: 'string', example: 'Emmanuel Akpan' },
    originLga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    harvestedAt: { type: 'string', format: 'date-time' },
    expiresAt: { type: 'string', format: 'date-time' },
    shelfLifePreserved: { type: 'boolean', example: true },
    chain: { type: 'array', items: traceabilityStepSchema },
  },
  required: [
    'batchId',
    'productId',
    'productName',
    'productLocalName',
    'originBatchId',
    'originFarmerId',
    'originFarmerName',
    'originLga',
    'harvestedAt',
    'expiresAt',
    'shelfLifePreserved',
    'chain',
  ],
};

const createBatchBodySchema = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    unit: { type: 'string', minLength: 1, maxLength: 50, example: 'bundle' },
    quantityAvailable: { type: 'integer', minimum: 1, example: 25 },
    unitPrice: { type: 'number', minimum: 0.01, example: 2500 },
    harvestedAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO 8601 UTC timestamp; defaults to now',
    },
    expiresAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO 8601 UTC timestamp; defaults from product.defaultShelfLifeHours',
    },
  },
  required: ['productId', 'lga', 'unit', 'quantityAvailable', 'unitPrice'],
  additionalProperties: false,
};

const updateBatchBodySchema = {
  type: 'object',
  properties: {
    unitPrice: { type: 'number', minimum: 0.01, example: 2750 },
    quantityAvailable: { type: 'integer', minimum: 0, example: 20 },
  },
  additionalProperties: false,
  description: 'Only unitPrice (NGN) and/or quantityAvailable may be updated',
};

@ApiTags('batches')
@Controller('batches')
export class BatchesController {
  constructor(private readonly batchesService: BatchesService) {}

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
    return this.batchesService.create(currentUser.id, body);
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
    return this.batchesService.update(params.id, currentUser.id, body);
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
