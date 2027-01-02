import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { eq } from 'drizzle-orm';
import { user, session, batches, auditLogs } from '../db/schema';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  /** GET /api/v1/admin/verifications */
  async getVerifications(status?: string, type?: string) {
    const where: any = {};

    if (status) {
      where.verification_status = status;
    }
    if (type === 'farmer') {
      where.role = 'FARMER';
    } else if (type === 'distributor') {
      where.role = 'DISTRIBUTOR';
    }

    const rows = await this.database.db.query.user.findMany({
      where,
      columns: {
        id: true,
        name: true,
        email: true,
        role: true,
        lga: true,
        verification_status: true,
        created_at: true,
      },
    });

    return { rows, count: rows.length };
  }

  /** PATCH /api/v1/admin/farmers/:userId/verify */
  async verifyFarmer(userId: string, status: string, notes?: string) {
    const [updatedUser] = await this.database.db
      .update(user)
      .set({
        verificationStatus: status, // camelCase per drizzle-orm convention
        verificationNotes: notes ?? null, // camelCase per drizzle-orm convention
      })
      .where(eq(user.id, userId))
      .returning();

    await this.database.db.insert(auditLogs).values({
      actorId: 'ADMIN',
      actorRole: 'ADMIN',
      action: 'USER_VERIFIED',
      entityType: 'user',
      entityId: userId,
      metadata: { verificationStatus: status, notes },
    });

    this.logger.log(`Farmer ${userId} verified/${status}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/distributors/:userId/verify */
  async verifyDistributor(userId: string, status: string, notes?: string) {
    const [updatedUser] = await this.database.db
      .update(user)
      .set({
        verificationStatus: status,
        verificationNotes: notes ?? null,
      })
      .where(eq(user.id, userId))
      .returning();

    await this.database.db.insert(auditLogs).values({
      actorId: 'ADMIN',
      actorRole: 'ADMIN',
      action: 'USER_VERIFIED',
      entityType: 'user',
      entityId: userId,
      metadata: { verificationStatus: status, notes },
    });

    this.logger.log(`Distributor ${userId} verified/${status}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/users/:userId/suspend */
  async suspendUser(
    userId: string,
    { suspended, reason }: { suspended: boolean; reason?: string },
  ) {
    const [updatedUser] = await this.database.db
      .update(user)
      .set({
        isSuspended: suspended,
        suspensionReason: reason ?? null,
      })
      .where(eq(user.id, userId))
      .returning();

    if (suspended) {
      await this.database.db.delete(session).where(eq(session.userId, userId));
    }

    await this.database.db.insert(auditLogs).values({
      actorId: 'ADMIN',
      actorRole: 'ADMIN',
      action: 'USER_SUSPENDED',
      entityType: 'user',
      entityId: userId,
      metadata: { suspended, reason },
    });

    this.logger.log(`User ${userId} suspended=${suspended}`);

    return updatedUser;
  }

  /** PATCH /api/v1/admin/batches/:id/flag */
  async flagBatch(batchId: string, { flagged, reason }: { flagged: boolean; reason?: string }) {
    const [updatedBatch] = await this.database.db
      .update(batches)
      .set({
        isFlagged: flagged,
        flagReason: reason ?? null,
      })
      .where(eq(batches.id, batchId))
      .returning();

    await this.database.db.insert(auditLogs).values({
      actorId: 'ADMIN',
      actorRole: 'ADMIN',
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
    const where: any = {};

    if (filters?.action) where.action = filters.action;
    if (filters?.actorId) where.actorId = filters.actorId;
    if (filters?.entityType) where.entityType = filters.entityType;
    if (filters?.entityId) where.entityId = filters.entityId;
    if (filters?.from) where.created_at = { gte: filters.from };
    if (filters?.to) {
      if (!where.created_at) where.created_at = {};
      where.created_at.lte = filters.to;
    }

    const data = await this.database.db.query.auditLogs.findMany({
      where,
      limit,
      offset: (page - 1) * limit,
    });

    return { total: data.length, rows: data };
  }
}
