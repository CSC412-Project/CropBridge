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
import { unifiedSearchResponseSchema } from './search.docs';
import { searchQuerySchema, type SearchQuery } from './search.schemas';
import { SearchService } from './search.service';
import type { UnifiedSearchResponse } from './search.util';

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @ApiOperation({
    summary: 'Unified full-text search across products and buyable retail batches',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    description:
      'PostgreSQL full-text search query across product name, local name, story, and notes',
  })
  @ApiQuery({
    name: 'type',
    required: false,
    enum: ['products', 'batches', 'all'],
    description: 'Limit results to products, batches, or both (default: all)',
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
    name: 'lga',
    required: false,
    enum: [...AKWA_IBOM_LGAS],
    description: 'Filter batches to one Akwa Ibom LGA',
  })
  @ApiQuery({
    name: 'inSeasonNow',
    required: false,
    type: Boolean,
    description: 'When true, include only year-round crops or crops peaking this UTC month',
  })
  @ApiQuery({
    name: 'storageNeeds',
    required: false,
    enum: ['AMBIENT', 'COOL_ROOM', 'CHILLED'],
    description: 'Filter batches by required storage condition',
  })
  @ApiQuery({
    name: 'spoilageRisk',
    required: false,
    enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EXPIRED'],
    description: 'Filter batches by computed spoilage risk tier',
  })
  @ApiQuery({
    name: 'expiringSoon',
    required: false,
    type: Boolean,
    description: 'When true, return only batches inside the expiring-soon markdown window',
  })
  @ApiQuery({
    name: 'minPrice',
    required: false,
    type: Number,
    description: 'Minimum effective unit price in NGN (after auto-markdown)',
  })
  @ApiQuery({
    name: 'maxPrice',
    required: false,
    type: Number,
    description: 'Maximum effective unit price in NGN (after auto-markdown)',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: '1-indexed page number (default: 1)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Maximum items per section per page (1-100, default: 20)',
  })
  @ApiOkResponse({
    description: 'Raw JSON paginated search results',
    schema: unifiedSearchResponseSchema,
  })
  @ApiBadRequestResponse({ description: 'Raw JSON validation error' })
  search(
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQuery,
  ): Promise<UnifiedSearchResponse> {
    return this.searchService.search(query);
  }
}
