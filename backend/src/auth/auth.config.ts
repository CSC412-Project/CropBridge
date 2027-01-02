import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { z } from 'zod';
import { akwaIbomLgaSchema } from '../common/lgas';
import type { Database } from '../db';
import * as schema from '../db/schema';
import { BETTER_AUTH_BASE_PATH } from './auth.paths';

export { BETTER_AUTH_BASE_PATH };

export const USER_ROLES = ['FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN'] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const userRoleSchema = z.enum(USER_ROLES);
/** Roles that may be requested through public email/password signup. */
export const publicSignupRoleSchema = z.enum(['FARMER', 'DISTRIBUTOR', 'CUSTOMER']);

export type BetterAuthEnvironment = Record<string, string | undefined>;

export const DEFAULT_FRONTEND_ORIGIN = 'http://localhost:5173';

/** Resolve comma-separated FRONTEND_URL values into Better Auth trusted origins. */
export function resolveTrustedOrigins(frontendUrl: string | undefined): string[] {
  const origins = (frontendUrl ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return origins.length > 0 ? origins : [DEFAULT_FRONTEND_ORIGIN];
}

/**
 * Read the Better Auth signing secret exclusively from the environment.
 * Never fall back to a hardcoded secret.
 */
export function resolveBetterAuthSecret(env: BetterAuthEnvironment = process.env): string {
  const secret = env.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'Invalid auth configuration: BETTER_AUTH_SECRET is required (set it in backend/.env)',
    );
  }
  return secret;
}

/** Resolve the public base URL Better Auth uses for cookies and origin checks. */
export function resolveBetterAuthUrl(env: BetterAuthEnvironment = process.env): string {
  const url = env.BETTER_AUTH_URL?.trim();
  return url || 'http://localhost:3000';
}

/**
 * Build the Better Auth instance backed by Drizzle/PostgreSQL.
 * Email+password auth is enabled and the `user` model is extended with the
 * CropBridge `role` and Akwa Ibom `lga` fields, both validated with Zod.
 */
export function createBetterAuth(db: Database, env: BetterAuthEnvironment = process.env) {
  return betterAuth({
    appName: 'CropBridge',
    baseURL: resolveBetterAuthUrl(env),
    basePath: BETTER_AUTH_BASE_PATH,
    secret: resolveBetterAuthSecret(env),
    trustedOrigins: resolveTrustedOrigins(env.FRONTEND_URL),
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: {
      enabled: true,
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: 'CUSTOMER',
          validator: {
            input: publicSignupRoleSchema,
          },
        },
        lga: {
          type: 'string',
          required: true,
          validator: {
            input: akwaIbomLgaSchema,
          },
        },
        isSuspended: {
          type: 'boolean',
          required: false,
          input: false,
          defaultValue: false,
        },
      },
    },
    databaseHooks: {
      user: {
        update: {
          before: async (data) => {
            const { role: _role, isSuspended: _isSuspended, ...safeData } = data;
            return { data: safeData };
          },
        },
      },
    },
  });
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
