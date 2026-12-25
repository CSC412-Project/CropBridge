import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import type { PublicUser } from '../auth/auth.types';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe';
import { updateMeSchema, type UpdateMeInput } from './user.schemas';
import { publicUserSchema, updateProfileBodySchema } from './users.docs';
import { UsersService } from './users.service';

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
  @ApiBody({ schema: updateProfileBodySchema })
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
