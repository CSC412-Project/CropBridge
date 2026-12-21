import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import type { PublicUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import { AKWA_IBOM_LGAS } from '../common/lgas';
import { updateMeSchema, type UpdateMeInput } from './user.schemas';
import { UsersService } from './users.service';

const publicUserSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', example: 'usr_123' },
    name: { type: 'string', example: 'Akpan Effiong' },
    email: { type: 'string', format: 'email', example: 'farmer@cropbridge.test' },
    emailVerified: { type: 'boolean', example: false },
    image: { type: 'string', nullable: true, example: null },
    role: { type: 'string', enum: ['FARMER', 'DISTRIBUTOR', 'CUSTOMER'], example: 'FARMER' },
    lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'name', 'email', 'role', 'lga'],
};

@ApiTags('users')
@ApiCookieAuth('better-auth.session_token')
@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get the currently authenticated user profile' })
  @ApiOkResponse({
    description: 'Raw JSON profile of the authenticated user',
    schema: publicUserSchema,
  })
  getMe(@CurrentUser() currentUser: PublicUser): PublicUser {
    return currentUser;
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update the authenticated user name and/or Akwa Ibom LGA' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 100, example: 'Akpan Effiong' },
        lga: { type: 'string', enum: [...AKWA_IBOM_LGAS], example: 'Uyo' },
      },
      additionalProperties: false,
    },
  })
  @ApiOkResponse({
    description: 'Updated raw JSON user profile',
    schema: publicUserSchema,
  })
  updateMe(
    @CurrentUser() currentUser: PublicUser,
    @Body(new ZodValidationPipe(updateMeSchema)) body: UpdateMeInput,
  ): Promise<PublicUser> {
    return this.usersService.updateMe(currentUser.id, body);
  }
}
