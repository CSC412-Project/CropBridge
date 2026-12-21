/** CropBridge operates in a single currency: Nigerian Naira (NGN). */
export const CURRENCY = 'NGN' as const;

export type CurrencyCode = typeof CURRENCY;

/** Convert an integer kobo amount (1 NGN = 100 kobo) to a NGN decimal amount. */
export function koboToNgn(kobo: number): number {
  if (!Number.isFinite(kobo)) {
    throw new Error('kobo must be a finite number');
  }
  return kobo / 100;
}

/** Convert a NGN decimal amount to an integer kobo amount (rounded to nearest kobo). */
export function ngnToKobo(ngn: number): number {
  if (!Number.isFinite(ngn)) {
    throw new Error('ngn must be a finite number');
  }
  return Math.round(ngn * 100);
}
