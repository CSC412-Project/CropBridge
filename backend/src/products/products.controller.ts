import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import {
  listProductsQuerySchema,
  productDetailQuerySchema,
  productIdParamSchema,
  type ListProductsQuery,
  type ProductDetailQuery,
  type ProductIdParam,
} from './product.schemas';
import { ProductsService } from './products.service';
import type { ProductDetailResponse, ProductResponse } from './products.util';

const productSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string', example: 'Afang' },
    localName: { type: 'string', nullable: true, example: 'Afang' },
    category: { type: 'string', example: 'Leafy Vegetables' },
    imageUrl: { type: 'string', nullable: true, example: '/images/products/afang.jpg' },
    isHeritage: { type: 'boolean', example: true },
    story: { type: 'string', nullable: true },
    prepGuide: { type: 'string', nullable: true },
    storageTips: { type: 'string', nullable: true },
    defaultShelfLifeHours: { type: 'integer', example: 48 },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: [
    'id',
    'name',
    'category',
    'isHeritage',
    'defaultShelfLifeHours',
    'createdAt',
    'updatedAt',
  ],
};

const retailBatchSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    productId: { type: 'string', format: 'uuid' },
    ownerId: { type: 'string' },
    ownerName: { type: 'string', example: 'Idongesit Effiong' },
    sourceBatchId: { type: 'string', format: 'uuid', nullable: true },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Eket' },
    unit: { type: 'string', example: 'bundle' },
    quantityAvailable: { type: 'integer', example: 20 },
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
    'ownerName',
    'lga',
    'unit',
    'quantityAvailable',
    'harvestedAt',
    'expiresAt',
    'hoursLeft',
    'freshnessStatus',
    'discountPercent',
    'unitPrice',
    'effectiveUnitPrice',
    'currency',
    'isBuyable',
  ],
};

const productDetailSchema = {
  ...productSchema,
  properties: {
    ...productSchema.properties,
    retailStock: {
      type: 'array',
      items: retailBatchSchema,
    },
  },
  required: [...productSchema.required, 'retailStock'],
};

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @ApiOperation({
    summary: 'List crops and traditional foods with optional awareness filters',
  })
  @ApiQuery({
    name: 'heritage',
    required: false,
    type: Boolean,
    description: 'When true, return only Akwa Ibom heritage foods',
  })
  @ApiQuery({
    name: 'category',
    required: false,
    type: String,
    description: 'Exact (case-insensitive) product category',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description: 'Case-insensitive search across name, local name, and category',
  })
  @ApiOkResponse({
    description: 'Raw JSON array of products',
    schema: { type: 'array', items: productSchema },
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  list(
    @Query(new ZodValidationPipe(listProductsQuerySchema)) query: ListProductsQuery,
  ): Promise<ProductResponse[]> {
    return this.productsService.list(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a product with heritage content and currently buyable distributor retail stock',
  })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiQuery({
    name: 'lga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter linked retail stock to one Akwa Ibom LGA',
  })
  @ApiOkResponse({
    description: 'Raw JSON product with heritage content and FEFO retail stock',
    schema: productDetailSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  getById(
    @Param(new ZodValidationPipe(productIdParamSchema)) params: ProductIdParam,
    @Query(new ZodValidationPipe(productDetailQuerySchema)) query: ProductDetailQuery,
  ): Promise<ProductDetailResponse> {
    return this.productsService.getById(params.id, query);
  }
}
