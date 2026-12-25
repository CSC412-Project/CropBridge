/** Better Auth is mounted under the global `/api/v1` API prefix. */
export const BETTER_AUTH_BASE_PATH = '/api/v1/auth';

/** True when the request URL targets the Better Auth mount (`/api/v1/auth/*`). */
export function isAuthRequestPath(url: string | undefined): boolean {
  const pathname = (url ?? '').split('?')[0];
  return pathname === BETTER_AUTH_BASE_PATH || pathname.startsWith(`${BETTER_AUTH_BASE_PATH}/`);
}
