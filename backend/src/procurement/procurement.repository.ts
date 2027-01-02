import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { batches, farmerProfiles, user } from '../db/schema';
import type { ProcurementCandidateRow } from './procurement.util';

/** Persistence access for read-only procurement match candidates. */
@Injectable()
export class ProcurementRepository {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  /**
   * Find active, non-expired, unflagged batches of one product owned by
   * VERIFIED, active FARMER accounts. FEFO-ordered at the SQL level, though
   * the pure matcher re-sorts by transit viability and LGA preference.
   */
  async findVerifiedFarmerCandidates(
    productId: string,
    now: Date,
  ): Promise<ProcurementCandidateRow[]> {
    return this.database.db
      .select({ batch: batches, farmerName: user.name })
      .from(batches)
      .innerJoin(user, eq(batches.ownerId, user.id))
      .innerJoin(farmerProfiles, eq(farmerProfiles.userId, user.id))
      .where(
        and(
          eq(user.role, 'FARMER'),
          eq(user.isSuspended, false),
          eq(farmerProfiles.verificationStatus, 'VERIFIED'),
          eq(batches.productId, productId),
          gt(batches.quantityAvailable, 0),
          gt(batches.expiresAt, now),
          sql`coalesce(${batches.isFlagged}, false) = false`,
        ),
      )
      .orderBy(asc(batches.expiresAt), asc(batches.createdAt), asc(batches.id));
  }
}
