/** Public-safe verified distributor shape (`GET /api/v1/distributors/verified`). */
export interface VerifiedDistributorResponse {
  userId: string;
  businessName: string;
  lga: string;
  coverageLgas: string[];
  storageCapacity: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
}

export interface VerifiedDistributorRow {
  userId: string;
  businessName: string;
  lga: string;
  coverageLgas: string[];
  storageCapacity: 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
  phone?: string;
  warehouseAddress?: string;
}

/**
 * Map a verified distributor row to its public-safe shape. Deliberately only
 * projects whitelisted fields so private phone/address/email values can never leak.
 */
export function toVerifiedDistributorResponse(
  row: VerifiedDistributorRow,
): VerifiedDistributorResponse {
  return {
    userId: row.userId,
    businessName: row.businessName,
    lga: row.lga,
    coverageLgas: row.coverageLgas,
    storageCapacity: row.storageCapacity,
  };
}
