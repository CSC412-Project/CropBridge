import { describe, expect, test } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { AuditLog, UserRole } from '../src/db/schema';
import { AuditService, type AuditLogInput } from '../src/audit/audit.service';
import { DatabaseService } from '../src/db/database.service';
import { batches, distributorProfiles, farmerProfiles, user } from '../src/db/schema';
import { AdminService } from '../src/admin/admin.service';

describe('AdminService verification updates', () => {
  test.each([
    ['farmer', farmerProfiles, 'verifyFarmer'],
    ['distributor', distributorProfiles, 'verifyDistributor'],
  ] as const)(
    'updates the %s profile and audits the real admin actor',
    async (kind, profileTable, action) => {
      let profileValues: Record<string, unknown> | undefined;
      let userValues: Record<string, unknown> | undefined;
      const tx = {
        update(table: unknown) {
          return {
            set(values: Record<string, unknown>) {
              if (table === user) userValues = values;
              if (table === profileTable) profileValues = values;
              return this;
            },
            where() {
              return this;
            },
            async returning() {
              return table === user
                ? [
                    {
                      id: 'target-user',
                      name: 'Target User',
                      email: 'target@cropbridge.test',
                      role: kind === 'farmer' ? 'FARMER' : 'DISTRIBUTOR',
                      verificationStatus: 'VERIFIED',
                      verificationNotes: 'Reviewed',
                    },
                  ]
                : [{ userId: 'target-user' }];
            },
          };
        },
      };
      const database = {
        db: {
          async transaction<T>(work: (transaction: typeof tx) => Promise<T>) {
            return work(tx);
          },
        },
      } as unknown as DatabaseService;
      const auditEntries: AuditLogInput[] = [];
      class RecordingAuditService extends AuditService {
        override async log(input: AuditLogInput): Promise<AuditLog> {
          auditEntries.push(input);
          return {} as AuditLog;
        }
      }

      const service = new AdminService(database, new RecordingAuditService());
      const updated =
        action === 'verifyFarmer'
          ? await service.verifyFarmer(
              'target-user',
              'VERIFIED',
              'Reviewed',
              'admin-real-id',
              'ADMIN',
            )
          : await service.verifyDistributor(
              'target-user',
              'VERIFIED',
              'Reviewed',
              'admin-real-id',
              'ADMIN',
            );

      expect(profileValues).toMatchObject({
        verificationStatus: 'VERIFIED',
        verificationNotes: 'Reviewed',
        verifiedBy: 'admin-real-id',
      });

      expect(profileValues?.verifiedAt).toBeInstanceOf(Date);
      expect(userValues).toEqual({ verificationStatus: 'VERIFIED', verificationNotes: 'Reviewed' });
      expect(updated).not.toHaveProperty('password');
      expect(auditEntries).toHaveLength(1);
      expect(auditEntries[0]).toMatchObject({
        actorId: 'admin-real-id',
        actorRole: 'ADMIN' satisfies UserRole,
        action: 'USER_VERIFIED',
        entityId: 'target-user',
      });
    },
  );

  describe('AdminService batch flagging', () => {
    test('throws when the batch does not exist and does not write an audit log', async () => {
      const database = {
        db: {
          update(table: unknown) {
            expect(table).toBe(batches);
            return {
              set() {
                return this;
              },
              where() {
                return this;
              },
              returning() {
                return Promise.resolve([]);
              },
            };
          },
        },
      } as unknown as DatabaseService;
      const auditEntries: AuditLogInput[] = [];
      class RecordingAuditService extends AuditService {
        override async log(input: AuditLogInput): Promise<AuditLog> {
          auditEntries.push(input);
          return {} as AuditLog;
        }
      }

      const service = new AdminService(database, new RecordingAuditService());

      await expect(
        service.flagBatch('missing-batch', { flagged: true }, 'admin-real-id', 'ADMIN'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(auditEntries).toHaveLength(0);
    });
  });

  test('applies every audit-log filter and pagination through Drizzle predicates', async () => {
    const predicates: unknown[] = [];
    let selectedLimit = 0;
    let selectedOffset = 0;
    const rows = [{ id: 'audit-row' }];
    const database = {
      db: {
        select(selection?: unknown) {
          const countSelection = selection !== undefined;
          return {
            from() {
              return {
                where(predicate: unknown) {
                  predicates.push(predicate);
                  if (countSelection) return Promise.resolve([{ total: 3 }]);
                  return {
                    orderBy() {
                      return {
                        limit(limit: number) {
                          selectedLimit = limit;
                          return {
                            offset(offset: number) {
                              selectedOffset = offset;
                              return Promise.resolve(rows);
                            },
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      },
    } as unknown as DatabaseService;
    const service = new AdminService(database);
    const from = new Date('2026-01-01T00:00:00.000Z');
    const to = new Date('2026-02-01T00:00:00.000Z');

    const result = await service.getAuditLogs(
      {
        action: 'USER_VERIFIED',
        actorId: 'admin-real-id',
        entityType: 'user',
        entityId: 'target-user',
        from,
        to,
      },
      2,
      25,
    );

    const query = new PgDialect().sqlToQuery(predicates[0] as SQL);
    expect(query.sql).toContain('"action" =');
    expect(query.sql).toContain('"actor_id" =');
    expect(query.sql).toContain('"entity_type" =');
    expect(query.sql).toContain('"entity_id" =');
    expect(query.sql).toContain('"created_at" >=');
    expect(query.sql).toContain('"created_at" <=');
    expect(query.params).toEqual([
      'USER_VERIFIED',
      'admin-real-id',
      'user',
      'target-user',
      from.toISOString(),
      to.toISOString(),
    ]);
    expect(selectedLimit).toBe(25);
    expect(selectedOffset).toBe(25);
    expect(result).toEqual({ total: 3, rows });
  });
});
