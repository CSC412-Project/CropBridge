/**
 * Whether retail sales require a VERIFIED distributor profile. Defaults to true
 * so unverified distributor stock is hidden unless explicitly disabled.
 */
export function resolveRequireVerification(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const value = env.REQUIRE_DISTRIBUTOR_VERIFICATION?.trim().toLowerCase();
  return value === undefined || value === '' || value === 'true';
}
