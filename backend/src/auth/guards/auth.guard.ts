import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth.types';
import { AuthService } from '../auth.service';

/**
 * Requires a valid Better Auth session cookie/header and attaches the
 * authenticated user + session to the request for downstream handlers.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (request.user) {
      if (request.user.isSuspended) {
        throw new ForbiddenException('User account is suspended');
      }
      return true;
    }

    const session = await this.authService.getSession(request.headers);
    if (!session?.user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (session.user.isSuspended) {
      throw new ForbiddenException('User account is suspended');
    }

    request.user = session.user;
    request.session = session.session;
    return true;
  }
}
