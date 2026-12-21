import { Pool } from 'pg';
import { z } from 'zod';

const smokeSchema = z.object({
  service: z.string().min(1),
});

export interface SmokeDependencyStatus {
  zod: boolean;
  pg: boolean;
}

/**
 * Minimal smoke check that Zod and pg are bundled and loadable at runtime.
 * Never opens a PostgreSQL connection.
 */
export function checkSmokeDependencies(): SmokeDependencyStatus {
  const parsed = smokeSchema.safeParse({ service: 'cropbridge-api' });
  const pool = new Pool({ connectionString: 'postgres://localhost:5432/cropbridge' });
  const pg = typeof pool.connect === 'function' && typeof pool.end === 'function';
  void pool.end();
  return { zod: parsed.success, pg };
}
