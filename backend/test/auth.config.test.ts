import { describe, expect, test } from 'bun:test';
import {
  BETTER_AUTH_BASE_PATH,
  createBetterAuth,
  resolveBetterAuthSecret,
  resolveBetterAuthUrl,
  resolveTrustedOrigins,
  USER_ROLES,
  publicSignupRoleSchema,
  userRoleSchema,
} from '../src/auth/auth.config';
import { akwaIbomLgaSchema } from '../src/common/lgas';
import { createDatabase } from '../src/db';

describe('Better Auth configuration', () => {
  test('requires BETTER_AUTH_SECRET from the environment', () => {
    expect(() => resolveBetterAuthSecret({})).toThrow(/BETTER_AUTH_SECRET is required/);
    expect(() => resolveBetterAuthSecret({ BETTER_AUTH_SECRET: '   ' })).toThrow(
      /BETTER_AUTH_SECRET is required/,
    );
    expect(resolveBetterAuthSecret({ BETTER_AUTH_SECRET: '  secret-value  ' })).toBe(
      'secret-value',
    );
  });

  test('resolves BETTER_AUTH_URL with localhost default', () => {
    expect(resolveBetterAuthUrl({})).toBe('http://localhost:3000');
    expect(resolveBetterAuthUrl({ BETTER_AUTH_URL: '   ' })).toBe('http://localhost:3000');
    expect(resolveBetterAuthUrl({ BETTER_AUTH_URL: 'https://api.cropbridge.test' })).toBe(
      'https://api.cropbridge.test',
    );
  });

  test('resolves FRONTEND_URL into trusted Better Auth origins', () => {
    expect(resolveTrustedOrigins(undefined)).toEqual(['http://localhost:5173']);
    expect(resolveTrustedOrigins('   ')).toEqual(['http://localhost:5173']);
    expect(resolveTrustedOrigins('https://cropbridge.test, https://admin.cropbridge.test')).toEqual(
      ['https://cropbridge.test', 'https://admin.cropbridge.test'],
    );
  });

  test('role schema includes ADMIN while public signup excludes it', () => {
    expect(USER_ROLES).toEqual(['FARMER', 'DISTRIBUTOR', 'CUSTOMER', 'ADMIN']);
    for (const role of USER_ROLES) {
      expect(userRoleSchema.safeParse(role).success).toBe(true);
    }
    expect(publicSignupRoleSchema.safeParse('ADMIN').success).toBe(false);
    for (const invalid of ['farmer', '', null]) {
      expect(userRoleSchema.safeParse(invalid).success).toBe(false);
    }
  });

  test('Better Auth is configured at /api/v1/auth with email+password and Zod-validated user fields', async () => {
    const connection = createDatabase('postgresql://postgres:postgres@127.0.0.1:1/cropbridge');
    try {
      const auth = createBetterAuth(connection.db, {
        BETTER_AUTH_SECRET: 'test-secret-that-is-at-least-32-characters-long',
        BETTER_AUTH_URL: 'http://localhost:3000',
        FRONTEND_URL: 'http://localhost:5173',
      });

      expect(auth.options.basePath).toBe(BETTER_AUTH_BASE_PATH);
      expect(auth.options.trustedOrigins).toContain('http://localhost:5173');
      expect(auth.options.basePath).toBe('/api/v1/auth');
      expect(auth.options.emailAndPassword?.enabled).toBe(true);

      const additionalFields = auth.options.user?.additionalFields;
      expect(additionalFields?.role?.type).toBe('string');
      expect(additionalFields?.role?.defaultValue).toBe('CUSTOMER');
      expect(additionalFields?.lga?.type).toBe('string');
      expect(additionalFields?.lga?.required).toBe(true);
      expect(additionalFields?.role?.validator?.input).toBe(publicSignupRoleSchema);
      expect(additionalFields?.lga?.validator?.input).toBe(akwaIbomLgaSchema);
      expect(additionalFields?.isSuspended?.defaultValue).toBe(false);
      expect(additionalFields?.isSuspended?.input).toBe(false);

      const beforeUpdate = auth.options.databaseHooks?.user?.update?.before;
      expect(beforeUpdate).toBeDefined();
      const updateResult = await beforeUpdate?.({
        role: 'ADMIN',
        isSuspended: true,
        name: 'Updated name',
      });
      expect(updateResult).toEqual({ data: { name: 'Updated name' } });
    } finally {
      await connection.pool.end();
    }
  });
});
