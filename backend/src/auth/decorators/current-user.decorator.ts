import type { ExecutionContext } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';
import type { AuthenticatedRequest, PublicUser } from '../auth.types';

/**
 * Injects the authenticated user (or a specific field of it) populated by
 * `AuthGuard`. Example: `@CurrentUser() user: PublicUser` or
 * `@CurrentUser('id') userId: string`.
 */
export const CurrentUser = createParamDecorator(
  (
    data: keyof PublicUser | undefined,
    ctx: ExecutionContext,
  ): PublicUser | PublicUser[keyof PublicUser] | undefined => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      return undefined;
    }
    return data ? user[data] : user;
  },
);
