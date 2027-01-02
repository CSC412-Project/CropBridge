import { AKWA_IBOM_LGAS } from './lgas';

/**
 * Deterministic static road-transit matrix for the 31 Akwa Ibom State LGAs.
 * Estimated road transit hours — zero Maps APIs, zero external dependencies.
 *
 * - Same LGA:                                          ~1h
 * - Adjacent / Uyo hub corridors:                     ~2–3h
 * - Distant / riverine corridors (Eastern Obolo/Ibeno/Mbo/Oron
 *   <-> Ini/Ikot Ekpene):                             ~4–6h
 *
 * The matrix is symmetric (transit A→B === B→A). Unmatched
 * / unknown LGAs default to a generous 6h estimate.
 */
function buildEstimatedHours(): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};

  // Initialize all LGAs with same-LGA = 1 and defaults
  for (const lga of AKWA_IBOM_LGAS) {
    result[lga] = {};
    result[lga][lga] = 1;
    for (const other of AKWA_IBOM_LGAS) {
      if (other !== lga) {
        result[lga][other] = 6; // default distant
      }
    }
  }

  // Uyo hub corridors (adjacent to Uyo): ~2–3h
  // Uyo is the 31st LGA; set hub connections for LGAs adjacent to Uyo
  const uyoAdjacentLgAs = ['Essien Udim', 'Ibesikpo Asutan', 'Ibiono Ibom', 'Itu'];
  for (const lga of uyoAdjacentLgAs) {
    // Set lga <-> Uyo both ways to 3 hours
    result[lga]['Uyo'] = 3;
    result['Uyo'] = result['Uyo'] || {};
    result['Uyo'][lga] = 3;
  }
  // Ensure Uyo <-> Uyo is 1
  result['Uyo'] = result['Uyo'] || {};
  result['Uyo']['Uyo'] = 1;

  // Distant / riverine corridor pairs: Eastern Obolo/Ibeno/Mbo/Oron <-> Ini/Ikot Ekpene ~5h
  const distantPairs: [string, string][] = [
    ['Eastern Obolo', 'Ini'],
    ['Eastern Obolo', 'Ikot Ekpene'],
    ['Ibeno', 'Ini'],
    ['Ibeno', 'Ikot Ekpene'],
    ['Mbo', 'Ini'],
    ['Mbo', 'Ikot Ekpene'],
    ['Oron', 'Ini'],
    ['Oron', 'Ikot Ekpene'],
  ];
  for (const [a, b] of distantPairs) {
    result[a] = result[a] || {};
    result[b] = result[b] || {};
    result[a][b] = 5;
    result[b][a] = 5;
  }

  // All remaining non-same-LGA entries default to 2h (adjacent).
  // We already initialized everything to 6 (distant) above, so only set
  // entries not already overridden to 5 (distant).
  for (let i = 0; i < AKWA_IBOM_LGAS.length; i += 1) {
    for (let j = i + 1; j < AKWA_IBOM_LGAS.length; j += 1) {
      const a = AKWA_IBOM_LGAS[i];
      const b = AKWA_IBOM_LGAS[j];
      // If not already set to 5 (distant), set to 2 (adjacent)
      if (!(a in result && b in result[a])) {
        result[a] = result[a] || {};
        result[b] = result[b] || {};
        result[a][b] = 2;
        result[b][a] = 2;
      }
    }
  }

  return result;
}

const ESTIMATED_HOURS = buildEstimatedHours();

/**
 * Look up estimated transit hours between two Akwa Ibom LGAs.
 * The matrix is symmetric; missing lookups fall back to 6h.
 */
function lookupTransitHours(origin: string, destination: string): number {
  if (origin === destination) {
    return 1;
  }
  const originRow = ESTIMATED_HOURS[origin];
  if (!originRow) {
    return 6;
  }
  const hours = originRow[destination];
  return hours != null ? hours : 6;
}

/**
 * Estimated road transit hours between two Akwa Ibom LGAs.
 */
export function getEstimatedTransitHours(originLga: string, destinationLga: string): number {
  return lookupTransitHours(originLga, destinationLga);
}

/**
 * Warning level for a transit assessment.
 */
export type TransitWarning = 'NONE' | 'TIGHT_WINDOW' | 'EXCEEDS_SHELF_LIFE';

/**
 * Result of computing transit assessment for a batch given its current hours-left and
 * origin/destination LGAs.
 */
export interface TransitAssessment {
  /** Estimated road transit hours from origin LGA to destination LGA. */
  estimatedTransitHours: number;
  /** Hours remaining after the estimated transit (may be negative). */
  remainingAfterTransitHours: number;
  /** Warning level indicating whether the trip is safe, tight, or exceeds shelf life. */
  transitWarning: TransitWarning;
}

/**
 * Compute transit assessment for a batch given its current hours-left and
 * origin/destination LGAs.
 *
 * - `TIGHT_WINDOW`: remainingAfterTransitHours <= 12 (close to expiry during transit)
 * - `EXCEEDS_SHELF_LIFE`: remainingAfterTransitHours <= 0 (batch would expire during or before transit)
 */
export function computeTransitAssessment(
  originLga: string,
  destinationLga: string,
  hoursLeft: number,
): TransitAssessment {
  const estimatedTransitHours = lookupTransitHours(originLga, destinationLga);
  const remainingAfterTransitHours = hoursLeft - estimatedTransitHours;
  let transitWarning: TransitWarning = 'NONE';

  if (remainingAfterTransitHours <= 0) {
    transitWarning = 'EXCEEDS_SHELF_LIFE';
  } else if (remainingAfterTransitHours <= 12) {
    transitWarning = 'TIGHT_WINDOW';
  } else {
    transitWarning = 'NONE';
  }

  return {
    estimatedTransitHours,
    remainingAfterTransitHours,
    transitWarning,
  };
}

/**
 * Pre-compute transit warnings for all destination LGAs given an origin LGA and
 * current hours-left. Returns a map of destinationLga -> TransitAssessment.
 */
export function computeAllTransitAssessments(
  originLga: string,
  hoursLeft: number,
): Record<string, TransitAssessment> {
  const assessments: Record<string, TransitAssessment> = {};
  for (const lga of AKWA_IBOM_LGAS) {
    assessments[lga] = computeTransitAssessment(originLga, lga, hoursLeft);
  }
  return assessments;
}

export { AKWA_IBOM_LGAS };
