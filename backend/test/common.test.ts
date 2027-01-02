import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_EXPIRING_DISCOUNT_PERCENT,
  DEFAULT_EXPIRING_SOON_HOURS,
  domainConfigSchema,
  parseDomainConfig,
} from '../src/common/config/domain-config';
import { CURRENCY, koboToNgn, ngnToKobo } from '../src/common/currency';
import { imageUrlSchema } from '../src/common/media';
import {
  AKWA_IBOM_LGAS,
  AKWA_IBOM_LGA_COUNT,
  akwaIbomLgaSchema,
  isAkwaIbomLga,
} from '../src/common/lgas';

describe('Akwa Ibom LGAs', () => {
  test('contains exactly the 31 canonical Akwa Ibom LGAs', () => {
    expect(AKWA_IBOM_LGAS).toHaveLength(31);
    expect(AKWA_IBOM_LGA_COUNT).toBe(31);
    expect(new Set(AKWA_IBOM_LGAS).size).toBe(31);
    expect([...AKWA_IBOM_LGAS]).toEqual([
      'Abak',
      'Eastern Obolo',
      'Eket',
      'Esit Eket',
      'Essien Udim',
      'Etim Ekpo',
      'Etinan',
      'Ibeno',
      'Ibesikpo Asutan',
      'Ibiono Ibom',
      'Ika',
      'Ikono',
      'Ikot Abasi',
      'Ikot Ekpene',
      'Ini',
      'Itu',
      'Mbo',
      'Mkpat Enin',
      'Nsit Atai',
      'Nsit Ibom',
      'Nsit Ubium',
      'Obot Akara',
      'Okobo',
      'Onna',
      'Oron',
      'Oruk Anam',
      'Udung Uko',
      'Ukanafun',
      'Uruan',
      'Urue-Offong/Oruko',
      'Uyo',
    ]);
  });

  test('schema accepts each canonical LGA', () => {
    for (const lga of AKWA_IBOM_LGAS) {
      expect(akwaIbomLgaSchema.safeParse(lga).success).toBe(true);
      expect(isAkwaIbomLga(lga)).toBe(true);
    }
  });

  test('schema rejects non-Akwa Ibom or differently-cased values', () => {
    for (const invalid of [
      'uyo',
      'UYO',
      'Lagos',
      'Calabar',
      'Port Harcourt',
      'Ibom',
      '',
      null,
      42,
    ]) {
      expect(akwaIbomLgaSchema.safeParse(invalid).success).toBe(false);
      expect(isAkwaIbomLga(invalid)).toBe(false);
    }
  });
});

describe('NGN currency helpers', () => {
  test('CURRENCY is NGN', () => {
    expect(CURRENCY).toBe('NGN');
  });

  test('koboToNgn converts integer kobo to NGN', () => {
    expect(koboToNgn(0)).toBe(0);
    expect(koboToNgn(100)).toBe(1);
    expect(koboToNgn(250000)).toBe(2500);
    expect(koboToNgn(1234)).toBe(12.34);
  });

  test('ngnToKobo converts NGN to integer kobo with rounding', () => {
    expect(ngnToKobo(0)).toBe(0);
    expect(ngnToKobo(2500)).toBe(250000);
    expect(ngnToKobo(12.34)).toBe(1234);
    expect(ngnToKobo(0.29)).toBe(29);
    expect(ngnToKobo(19.999)).toBe(2000);
  });

  test('rejects non-finite values', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => koboToNgn(value)).toThrow(/finite/);
      expect(() => ngnToKobo(value)).toThrow(/finite/);
    }
  });
});

describe('domain config schema', () => {
  test('defaults thresholds when env vars are missing or blank', () => {
    expect(parseDomainConfig({})).toEqual({
      EXPIRING_SOON_HOURS: 48,
      EXPIRING_DISCOUNT_PERCENT: 20,
    });

    expect(
      parseDomainConfig({ EXPIRING_SOON_HOURS: '', EXPIRING_DISCOUNT_PERCENT: '   ' }),
    ).toEqual({
      EXPIRING_SOON_HOURS: DEFAULT_EXPIRING_SOON_HOURS,
      EXPIRING_DISCOUNT_PERCENT: DEFAULT_EXPIRING_DISCOUNT_PERCENT,
    });
  });

  test('parses string env values', () => {
    expect(
      parseDomainConfig({
        EXPIRING_SOON_HOURS: '24',
        EXPIRING_DISCOUNT_PERCENT: '15',
      }),
    ).toEqual({
      EXPIRING_SOON_HOURS: 24,
      EXPIRING_DISCOUNT_PERCENT: 15,
    });
  });

  test('accepts numeric values directly through the schema', () => {
    expect(
      domainConfigSchema.parse({
        EXPIRING_SOON_HOURS: 12.5,
        EXPIRING_DISCOUNT_PERCENT: 0,
      }),
    ).toEqual({
      EXPIRING_SOON_HOURS: 12.5,
      EXPIRING_DISCOUNT_PERCENT: 0,
    });
  });

  test('rejects invalid threshold values', () => {
    const invalidEnvCases: Array<Record<string, string>> = [
      { EXPIRING_SOON_HOURS: '0' },
      { EXPIRING_SOON_HOURS: '-5' },
      { EXPIRING_SOON_HOURS: 'abc' },
      { EXPIRING_DISCOUNT_PERCENT: '-1' },
      { EXPIRING_DISCOUNT_PERCENT: '101' },
      { EXPIRING_DISCOUNT_PERCENT: '12.5' },
      { EXPIRING_DISCOUNT_PERCENT: 'lots' },
    ];

    for (const env of invalidEnvCases) {
      expect(() => parseDomainConfig(env)).toThrow(/Invalid domain configuration/);
    }
  });
});

describe('image URL schema', () => {
  test('accepts safe relative paths and parsed HTTP(S) URLs', () => {
    for (const value of [
      '/images/crops/afang.jpg',
      'https://cropbridge.test/image.jpg',
      'http://cropbridge.test/image.jpg',
    ]) {
      expect(imageUrlSchema.safeParse(value).success).toBe(true);
    }
  });

  test('rejects protocol-relative paths, backslash variants and malformed URLs', () => {
    for (const value of [
      '//evil.com/image.jpg',
      '/\\evil.com/image.jpg',
      'https://',
      'http://[invalid',
      'javascript:alert(1)',
    ]) {
      expect(imageUrlSchema.safeParse(value).success).toBe(false);
    }
  });
});
