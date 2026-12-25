import { Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { closeDatabase, getDb, getPool, type Database } from './index';

/**
 * Injectable access point for the PostgreSQL connection and Drizzle instance.
 * Access is lazy so importing/constructing modules does not require a live DB.
 */
@Injectable()
export class DatabaseService {
  get db(): Database {
    return getDb();
  }

  get pool(): Pool {
    return getPool();
  }

  async close(): Promise<void> {
    await closeDatabase();
  }
}
