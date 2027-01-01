import type { IncomingHttpHeaders } from 'node:http';
import type { AkwaIbomLga } from '../common/lgas';
import { akwaIbomLgaSchema } from '../common/lgas';
import type { UserRole } from './auth.config';
import { userRoleSchema } from './auth.config';

/** Raw JSON user shape returned by `/api/v1/users/me`. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  lga: AkwaIbomLga;
  isSuspended?: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface AuthenticatedSession<User = PublicUser> {
  user: User;
  session: {
    id: string;
    userId: string;
    expiresAt: Date | string;
    [key: string]: unknown;
  };
}

/** Request shape after `AuthGuard` attaches the authenticated user/session. */
export interface AuthenticatedRequest {
  headers: IncomingHttpHeaders;
  user?: PublicUser;
  session?: AuthenticatedSession['session'];
}

export interface UserMapperInput {
  id: string;
  name: string;
  email: string;
  emailVerified?: boolean | null;
  image?: string | null;
  role: unknown;
  lga: unknown;
  isSuspended?: unknown;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

/** Validate and narrow Better Auth / Drizzle user rows for API output. */
export function toPublicUser(raw: UserMapperInput): PublicUser {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    emailVerified: Boolean(raw.emailVerified),
    image: raw.image ?? null,
    role: userRoleSchema.parse(raw.role),
    lga: akwaIbomLgaSchema.parse(raw.lga),
    isSuspended: Boolean(raw.isSuspended),
    createdAt: raw.createdAt ?? new Date(0),
    updatedAt: raw.updatedAt ?? raw.createdAt ?? new Date(0),
  };
}
