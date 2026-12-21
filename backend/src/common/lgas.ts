import { z } from 'zod';

/**
 * Canonical list of the 31 Local Government Areas of Akwa Ibom State, Nigeria.
 * Every `lga` field in the API MUST validate against this exact list.
 */
export const AKWA_IBOM_LGAS = [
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
] as const;

export type AkwaIbomLga = (typeof AKWA_IBOM_LGAS)[number];

export const AKWA_IBOM_LGA_COUNT = AKWA_IBOM_LGAS.length;

/** Zod enum schema for the 31 Akwa Ibom State LGAs. */
export const akwaIbomLgaSchema = z.enum(AKWA_IBOM_LGAS);

export function isAkwaIbomLga(value: unknown): value is AkwaIbomLga {
  return akwaIbomLgaSchema.safeParse(value).success;
}
