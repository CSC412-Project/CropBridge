import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';
import { resolveDatabaseUrl } from '../src/db';

/** Destructively recreate the public schema, then apply migrations and demo seed data. */
async function resetDatabase(): Promise<void> {
  const connectionString = resolveDatabaseUrl();
  const pool = new Pool({ connectionString });

  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
    await pool.query('CREATE SCHEMA public');
  } finally {
    await pool.end();
  }

  for (const command of [
    ['run', 'db:migrate'],
    ['run', 'db:seed'],
  ]) {
    const result = spawnSync('bun', command, {
      cwd: import.meta.dir + '/..',
      env: process.env,
      stdio: 'inherit',
    });

    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        `bun ${command.join(' ')} failed with exit code ${result.status ?? 'unknown'}`,
      );
    }
  }

  console.log('Database reset complete: migrations applied and demo data seeded.');
}

if (import.meta.main) {
  resetDatabase().catch((error: unknown) => {
    console.error('Database reset failed:', error);
    process.exitCode = 1;
  });
}
