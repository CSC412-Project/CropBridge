import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CURRENCY } from '../common/currency';
import { AKWA_IBOM_LGAS } from '../common/lgas';

export interface MetaLgasResponse {
  currency: 'NGN';
  lgas: string[];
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
}
