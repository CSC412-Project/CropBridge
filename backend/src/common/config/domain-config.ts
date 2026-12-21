import { z } from 'zod';

export const DEFAULT_EXPIRING_SOON_HOURS = 48;
export const DEFAULT_EXPIRING_DISCOUNT_PERCENT = 20;

function coerceEnvNumber(value: unknown, fallback: number): number {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return fallback;
    }
    return Number(trimmed);
  }
  if (typeof value === 'number') {
    return value;
  }
  return Number.NaN;
}

const expiringSoonHoursSchema = z.preprocess(
  (value) => coerceEnvNumber(value, DEFAULT_EXPIRING_SOON_HOURS),
  z.number().finite().positive(),
);

const expiringDiscountPercentSchema = z.preprocess(
  (value) => coerceEnvNumber(value, DEFAULT_EXPIRING_DISCOUNT_PERCENT),
  z.number().finite().int().min(0).max(100),
);

/**
 * Domain threshold env schema. Values may be passed as strings (as from
 * `process.env`) or numbers; blank/undefined values fall back to defaults.
 */
export const domainConfigSchema = z.object({
  EXPIRING_SOON_HOURS: expiringSoonHoursSchema,
  EXPIRING_DISCOUNT_PERCENT: expiringDiscountPercentSchema,
});

export type DomainConfig = z.infer<typeof domainConfigSchema>;

export function parseDomainConfig(
  env: Record<string, string | undefined> = process.env,
): DomainConfig {
  const result = domainConfigSchema.safeParse({
    EXPIRING_SOON_HOURS: env.EXPIRING_SOON_HOURS,
    EXPIRING_DISCOUNT_PERCENT: env.EXPIRING_DISCOUNT_PERCENT,
  });

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid domain configuration: ${details}`);
  }

  return result.data;
}
