import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { z } from 'zod';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

const databaseUrlSchema = z
  .string()
  .trim()
  .min(1, 'DATABASE_URL is required')
  .refine(
    (value) => /^postgres(?:ql)?:\/\//.test(value),
    'DATABASE_URL must be a PostgreSQL connection string (postgres:// or postgresql://)',
  );

/** Validate DATABASE_URL from the environment (read lazily so tests need no live DB). */
export function resolveDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  const result = databaseUrlSchema.safeParse(env.DATABASE_URL);
  if (!result.success) {
    const details = result.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid database configuration: ${details}`);
  }
  return result.data;
}

export interface DatabaseConnection {
  db: Database;
  pool: Pool;
}

/** Create a Drizzle instance backed by a pg Pool. Does not open a connection eagerly. */
export function createDatabase(config: string | PoolConfig): DatabaseConnection {
  const poolConfig: PoolConfig = typeof config === 'string' ? { connectionString: config } : config;
  const pool = new Pool(poolConfig);
  const db = drizzle(pool, { schema });
  return { db, pool };
}

let poolSingleton: Pool | undefined;
let dbSingleton: Database | undefined;

/** Lazy shared pg Pool configured from DATABASE_URL. */
export function getPool(): Pool {
  if (!poolSingleton) {
    poolSingleton = new Pool({ connectionString: resolveDatabaseUrl() });
  }
  return poolSingleton;
}

/** Lazy shared Drizzle instance configured from DATABASE_URL. */
export function getDb(): Database {
  if (!dbSingleton) {
    dbSingleton = drizzle(getPool(), { schema });
  }
  return dbSingleton;
}

/** Close the shared pool (useful for graceful shutdown and tests). */
export async function closeDatabase(): Promise<void> {
  const currentPool = poolSingleton;
  poolSingleton = undefined;
  dbSingleton = undefined;
  if (currentPool) {
    await currentPool.end();
  }
}

export { schema };
