import { describe, expect, test } from 'bun:test';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { IncomingHttpHeaders } from 'node:http';
import { AuthService } from '../src/auth/auth.service';
import type { AuthenticatedRequest, PublicUser } from '../src/auth/auth.types';
import { Roles } from '../src/auth/decorators/roles.decorator';
import { AuthGuard } from '../src/auth/guards/auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { updateMeSchema } from '../src/users/user.schemas';

function makeUser(role: PublicUser['role'] = 'FARMER'): PublicUser {
  return {
    id: `user-${role.toLowerCase()}`,
    name: 'Akpan Effiong',
    email: `${role.toLowerCase()}@cropbridge.test`,
    emailVerified: false,
    image: null,
    role,
    lga: 'Uyo',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function makeContext(
  request: Partial<AuthenticatedRequest> = {},
  handler: (...args: never[]) => unknown = () => undefined,
  controllerClass: new (...args: never[]) => unknown = class {},
): { context: ExecutionContext; request: AuthenticatedRequest } {
  const fullRequest: AuthenticatedRequest = {
    headers: {},
    ...request,
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => fullRequest,
    }),
    getHandler: () => handler,
    getClass: () => controllerClass,
  } as unknown as ExecutionContext;
  return { context, request: fullRequest };
}

describe('AuthGuard', () => {
  test('rejects requests without a valid session with 401', async () => {
    const fakeAuthService = {
      getSession: async () => null,
    } as unknown as AuthService;
    const guard = new AuthGuard(fakeAuthService);
    const { context } = makeContext();

    let thrown: unknown;
    try {
      await guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(UnauthorizedException);
  });

  test('attaches the authenticated user and session to the request', async () => {
    const user = makeUser('DISTRIBUTOR');
    const session = {
      id: 'session-1',
      userId: user.id,
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    };
    let receivedHeaders: IncomingHttpHeaders | undefined;
    const fakeAuthService = {
      getSession: async (headers: IncomingHttpHeaders) => {
        receivedHeaders = headers;
        return { user, session };
      },
    } as unknown as AuthService;
    const guard = new AuthGuard(fakeAuthService);
    const { context, request } = makeContext({ headers: { cookie: 'session=abc' } });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(receivedHeaders).toEqual({ cookie: 'session=abc' });
    expect(request.user).toEqual(user);
    expect(request.session).toEqual(session);
  });

  test('passes through when another guard already attached the user', async () => {
    let called = false;
    const fakeAuthService = {
      getSession: async () => {
        called = true;
        return null;
      },
    } as unknown as AuthService;
    const guard = new AuthGuard(fakeAuthService);
    const user = makeUser('CUSTOMER');
    const { context } = makeContext({ user });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(called).toBe(false);
  });

  test('rejects a suspended authenticated user with 403', async () => {
    const fakeAuthService = {
      getSession: async () => ({
        user: { ...makeUser('CUSTOMER'), isSuspended: true },
        session: {},
      }),
    } as unknown as AuthService;
    const guard = new AuthGuard(fakeAuthService);
    const { context } = makeContext();

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

class RoleProtectedController {
  @Roles('FARMER')
  farmerOnly(): void {}

  @Roles('FARMER', 'DISTRIBUTOR')
  wholesale(): void {}

  publicRoute(): void {}
}

class ClassLevelRoleController {
  @Roles('CUSTOMER')
  customerOverride(): void {}
}

describe('RolesGuard', () => {
  const reflector = new Reflector();

  test('allows routes without @Roles metadata', () => {
    const guard = new RolesGuard(reflector);
    const { context } = makeContext(
      { user: makeUser('CUSTOMER') },
      RoleProtectedController.prototype.publicRoute,
      RoleProtectedController,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  test('allows users whose role matches @Roles metadata', () => {
    const guard = new RolesGuard(reflector);
    const farmer = makeUser('FARMER');
    const farmerContext = makeContext(
      { user: farmer },
      RoleProtectedController.prototype.farmerOnly,
      RoleProtectedController,
    );
    expect(guard.canActivate(farmerContext.context)).toBe(true);

    const distributorContext = makeContext(
      { user: makeUser('DISTRIBUTOR') },
      RoleProtectedController.prototype.wholesale,
      RoleProtectedController,
    );
    expect(guard.canActivate(distributorContext.context)).toBe(true);
  });

  test('rejects users with non-matching roles with 403', () => {
    const guard = new RolesGuard(reflector);
    const { context } = makeContext(
      { user: makeUser('CUSTOMER') },
      RoleProtectedController.prototype.farmerOnly,
      RoleProtectedController,
    );

    let thrown: unknown;
    try {
      guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ForbiddenException);
  });

  test('rejects unauthenticated requests on role-protected routes with 401', () => {
    const guard = new RolesGuard(reflector);
    const { context } = makeContext(
      {},
      RoleProtectedController.prototype.farmerOnly,
      RoleProtectedController,
    );

    let thrown: unknown;
    try {
      guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(UnauthorizedException);
  });

  test('method-level @Roles overrides class-level metadata', () => {
    const guard = new RolesGuard(reflector);
    const { context } = makeContext(
      { user: makeUser('CUSTOMER') },
      ClassLevelRoleController.prototype.customerOverride,
      ClassLevelRoleController,
    );
    expect(guard.canActivate(context)).toBe(true);
  });
});

describe('updateMeSchema', () => {
  test('accepts name, lga, or both', () => {
    expect(updateMeSchema.parse({ name: '  Inimfon  ' })).toEqual({ name: 'Inimfon' });
    expect(updateMeSchema.parse({ lga: 'Ikot Ekpene' })).toEqual({ lga: 'Ikot Ekpene' });
    expect(updateMeSchema.parse({ name: 'Inimfon', lga: 'Uyo' })).toEqual({
      name: 'Inimfon',
      lga: 'Uyo',
    });
  });

  test('rejects empty updates, invalid LGAs, and disallowed fields', () => {
    expect(updateMeSchema.safeParse({}).success).toBe(false);
    expect(updateMeSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(updateMeSchema.safeParse({ lga: 'Lagos' }).success).toBe(false);
    expect(updateMeSchema.safeParse({ role: 'FARMER' }).success).toBe(false);
    expect(updateMeSchema.safeParse({ name: 'Inimfon', email: 'x@y.test' }).success).toBe(false);
  });
});
