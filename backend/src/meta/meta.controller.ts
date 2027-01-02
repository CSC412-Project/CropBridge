import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CURRENCY } from '../common/currency';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import {
  DEFAULT_MAX_UPLOAD_SIZE_MB,
  DEFAULT_RECOMMENDED_ASPECT_RATIOS,
  DEFAULT_ALT_TEXT_RULES,
} from '../common/media';

export interface MetaLgasResponse {
  currency: 'NGN';
  lgas: string[];
}

export interface MetaMediaStandardsResponse {
  currency: 'NGN';
  allowedMimeTypes: string[];
  maxUploadSizeMb: number;
  recommendedAspectRatios: number[];
  altTextRules: string[];
}

@ApiTags('meta')
@Controller('meta')
export class MetaController {
  @Get('lgas')
  @ApiOperation({ summary: 'List canonical Akwa Ibom State LGAs and active currency' })
  @ApiOkResponse({
    description: 'Raw JSON with active currency and the 31 Akwa Ibom LGAs',
    schema: {
      type: 'object',
      properties: {
        currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
        lgas: {
          type: 'array',
          items: { type: 'string' },
          example: ['Abak', 'Uyo'],
        },
      },
      required: ['currency', 'lgas'],
    },
  })
  getLgas(): MetaLgasResponse {
    return {
      currency: CURRENCY,
      lgas: [...AKWA_IBOM_LGAS],
    };
  }

  @Get('media-standards')
  @ApiOperation({ summary: 'Get media upload standards and accessibility rules' })
  @ApiOkResponse({
    description:
      'Raw JSON with media standards: allowed MIME types, max upload size, aspect ratios, and alt-text rules',
    schema: {
      type: 'object',
      properties: {
        currency: { type: 'string', enum: ['NGN'], example: 'NGN' },
        allowedMimeTypes: {
          type: 'array',
          items: { type: 'string' },
          example: ['image/jpeg', 'image/png', 'image/webp'],
        },
        maxUploadSizeMb: { type: 'number', example: 2 },
        recommendedAspectRatios: {
          type: 'array',
          items: { type: 'number' },
          example: [1, 1.5, 2],
        },
        altTextRules: {
          type: 'array',
          items: { type: 'string' },
          example: ['Provide a concise description of the image content'],
        },
      },
      required: ['currency'],
    },
  })
  getMediaStandards(): MetaMediaStandardsResponse {
    return {
      currency: CURRENCY,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxUploadSizeMb: DEFAULT_MAX_UPLOAD_SIZE_MB,
      recommendedAspectRatios: DEFAULT_RECOMMENDED_ASPECT_RATIOS,
      altTextRules: DEFAULT_ALT_TEXT_RULES,
    };
  }
}
