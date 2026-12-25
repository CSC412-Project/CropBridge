export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';

/**
 * Resolve allowed CORS origin(s) from FRONTEND_URL. Supports a single origin
 * or a comma-separated list; defaults to the local React dev server.
 */
export function resolveCorsOrigin(raw: string | undefined): string | string[] {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return DEFAULT_FRONTEND_URL;
  }

  const origins = trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (origins.length === 0) {
    return DEFAULT_FRONTEND_URL;
  }

  return origins.length === 1 ? origins[0] : origins;
}
