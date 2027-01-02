import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { auditLogs, type AuditLog, type UserRole } from '../db/schema';

export interface AuditLogInput {
  actorId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

/** Append-only audit writer shared by domain modules. */
@Injectable()
export class AuditService {
  constructor(private readonly database: DatabaseService = new DatabaseService()) {}

  async log(input: AuditLogInput): Promise<AuditLog> {
    const [created] = await this.database.db
      .insert(auditLogs)
      .values({
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata ?? {},
        ipAddress: input.ipAddress ?? null,
      })
      .returning();
    if (!created) {
      throw new Error('Failed to write audit log');
    }
    return created;
  }
}
