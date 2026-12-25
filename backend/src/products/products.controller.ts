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
import { productDetailSchema, productSchema } from './products.docs';
import { ProductsService } from './products.service';
import type { ProductDetailResponse, ProductResponse } from './products.util';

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
