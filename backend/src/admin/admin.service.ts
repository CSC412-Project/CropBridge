import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { and, count, desc, eq, gte, lte } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import {
  user,
  session,
  batches,
  auditLogs,
  farmerProfiles,
  distributorProfiles,
  type UserRole,
} from '../db/schema';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly database: DatabaseService = new DatabaseService(),
    private readonly auditService: AuditService = new AuditService(),
  ) {}

  /** GET /api/v1/admin/verifications */
  async getVerifications(status?: string, type?: string) {
    const rows = await this.database.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        lga: user.lga,
        verificationStatus: user.verificationStatus,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(
        and(
          status ? eq(user.verificationStatus, status) : undefined,
          type === 'farmer'
            ? eq(user.role, 'FARMER')
            : type === 'distributor'
              ? eq(user.role, 'DISTRIBUTOR')
              : undefined,
        ),
      );

    return { rows, count: rows.length };
  }

  /** PATCH /api/v1/admin/farmers/:userId/verify */
  async verifyFarmer(
    userId: string,
    status: 'VERIFIED' | 'REJECTED',
    notes: string | undefined,
    actorId: string,
    actorRole: UserRole,
  ) {
    const now = new Date();
    const updatedUser = await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(user)
        .set({ verificationStatus: status, verificationNotes: notes ?? null })
        .where(eq(user.id, userId))
        .returning({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          verificationStatus: user.verificationStatus,
          verificationNotes: user.verificationNotes,
        });
      if (!updated) {
        throw new NotFoundException('Farmer not found');
      }

      const [profile] = await tx
        .update(farmerProfiles)
        .set({
          verificationStatus: status,
          verificationNotes: notes ?? null,
          verifiedAt: status === 'VERIFIED' ? now : null,
          verifiedBy: status === 'VERIFIED' ? actorId : null,
          updatedAt: now,
        })
        .where(eq(farmerProfiles.userId, userId))
        .returning({ userId: farmerProfiles.userId });
      if (!profile) {
        throw new NotFoundException('Farmer profile not found');
      }
      return updated;
    });

    await this.auditService.log({
      actorId,
      actorRole,
      action: 'USER_VERIFIED',
      entityType: 'user',
      entityId: userId,
      metadata: { verificationStatus: status, notes, profileType: 'farmer' },
    });

    this.logger.log(`Farmer ${userId} verified/${status}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/distributors/:userId/verify */
  async verifyDistributor(
    userId: string,
    status: 'VERIFIED' | 'REJECTED',
    notes: string | undefined,
    actorId: string,
    actorRole: UserRole,
  ) {
    const now = new Date();
    const updatedUser = await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(user)
        .set({ verificationStatus: status, verificationNotes: notes ?? null })
        .where(eq(user.id, userId))
        .returning({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          verificationStatus: user.verificationStatus,
          verificationNotes: user.verificationNotes,
        });
      if (!updated) {
        throw new NotFoundException('Distributor not found');
      }

      const [profile] = await tx
        .update(distributorProfiles)
        .set({
          verificationStatus: status,
          verificationNotes: notes ?? null,
          verifiedAt: status === 'VERIFIED' ? now : null,
          verifiedBy: status === 'VERIFIED' ? actorId : null,
          updatedAt: now,
        })
        .where(eq(distributorProfiles.userId, userId))
        .returning({ userId: distributorProfiles.userId });
      if (!profile) {
        throw new NotFoundException('Distributor profile not found');
      }
      return updated;
    });

    await this.auditService.log({
      actorId,
      actorRole,
      action: 'USER_VERIFIED',
      entityType: 'user',
      entityId: userId,
      metadata: { verificationStatus: status, notes, profileType: 'distributor' },
    });

    this.logger.log(`Distributor ${userId} verified/${status}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/users/:userId/suspend */
  async suspendUser(
    userId: string,
    { suspended, reason }: { suspended: boolean; reason?: string },
    actorId: string,
    actorRole: UserRole,
  ) {
    const updatedUser = await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(user)
        .set({
          isSuspended: suspended,
          suspensionReason: reason ?? null,
        })
        .where(eq(user.id, userId))
        .returning({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          isSuspended: user.isSuspended,
        });
      if (!updated) {
        throw new NotFoundException('User not found');
      }

      if (suspended) {
        await tx.delete(session).where(eq(session.userId, userId));
      }
      return updated;
    });

    await this.auditService.log({
      actorId,
      actorRole,
      action: 'USER_SUSPENDED',
      entityType: 'user',
      entityId: userId,
      metadata: { suspended, reason },
    });
    this.logger.log(`User ${userId} suspended=${suspended}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/batches/:id/flag */
  async flagBatch(
    batchId: string,
    { flagged, reason }: { flagged: boolean; reason?: string },
    actorId: string,
    actorRole: UserRole,
  ) {
    const [updatedBatch] = await this.database.db
      .update(batches)
      .set({
        isFlagged: flagged,
        flagReason: reason ?? null,
      })
      .where(eq(batches.id, batchId))
      .returning();

    if (!updatedBatch) {
      throw new NotFoundException('Batch not found');
    }

    await this.auditService.log({
      actorId,
      actorRole,
      action: 'BATCH_FLAGGED',
      entityType: 'batch',
      entityId: batchId,
      metadata: { flagged, reason },
    });

    this.logger.log(`Batch ${batchId} flagged=${flagged}`);

    return updatedBatch;
  }

  /** GET /api/v1/admin/audit-logs */
  async getAuditLogs(
    filters?: {
      action?: string;
      actorId?: string;
      entityType?: string;
      entityId?: string;
      from?: Date;
      to?: Date;
    },
    page: number = 1,
    limit: number = 50,
  ) {
    const where = and(
      filters?.action ? eq(auditLogs.action, filters.action) : undefined,
      filters?.actorId ? eq(auditLogs.actorId, filters.actorId) : undefined,
      filters?.entityType ? eq(auditLogs.entityType, filters.entityType) : undefined,
      filters?.entityId ? eq(auditLogs.entityId, filters.entityId) : undefined,
      filters?.from ? gte(auditLogs.createdAt, filters.from) : undefined,
      filters?.to ? lte(auditLogs.createdAt, filters.to) : undefined,
    );
    const [countRow] = await this.database.db
      .select({ total: count() })
      .from(auditLogs)
      .where(where);
    const rows = await this.database.db
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    return { total: countRow?.total ?? 0, rows };
  }
}
