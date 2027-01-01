import { describe, expect, test } from 'bun:test';
import { AuditService } from '../src/audit/audit.service';
import type { DatabaseService } from '../src/db/database.service';

describe('AuditService', () => {
  test('writes one append-only audit row with the complete payload', async () => {
    let inserted: Record<string, unknown> | undefined;
    const database = {
      db: {
        insert() {
          return {
            values(value: Record<string, unknown>) {
              inserted = value;
              return {
                async returning() {
                  return [{ id: 'audit-1', ...value }];
                },
              };
            },
          };
        },
      },
    } as unknown as DatabaseService;

    const result = await new AuditService(database).log({
      actorId: 'user-1',
      actorRole: 'FARMER',
      action: 'BATCH_CREATED',
      entityType: 'batch',
      entityId: 'batch-1',
      metadata: { quantityAvailable: 4 },
      ipAddress: '127.0.0.1',
    });

    expect(inserted).toEqual({
      actorId: 'user-1',
      actorRole: 'FARMER',
      action: 'BATCH_CREATED',
      entityType: 'batch',
      entityId: 'batch-1',
      metadata: { quantityAvailable: 4 },
      ipAddress: '127.0.0.1',
    });
    expect(result).toMatchObject({ id: 'audit-1', action: 'BATCH_CREATED' });
  });

  test('supports system events without an actor', async () => {
    const database = {
      db: {
        insert() {
          return {
            values(value: Record<string, unknown>) {
              return {
                async returning() {
                  return [{ id: 'audit-2', ...value }];
                },
              };
            },
          };
        },
      },
    } as unknown as DatabaseService;

    const result = await new AuditService(database).log({
      action: 'SYSTEM_CHECK',
      entityType: 'system',
      entityId: 'system',
    });

    expect(result).toMatchObject({ actorId: null, actorRole: null, metadata: {} });
  });
});
