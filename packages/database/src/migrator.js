import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTransaction } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');

const ADVISORY_LOCK_KEY = 8421001;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Run versioned SQL migrations sequentially under a PostgreSQL advisory lock.
 */
export async function runMigrations(
  pool,
  { migrationsDir = MIGRATIONS_DIR, includeRls = true } = {}
) {
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => includeRls || !f.includes('rls'))
    .sort();

  const lockClient = await pool.connect();
  let lockAcquired = false;

  try {
    try {
      await lockClient.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
      lockAcquired = true;
    } catch {
      // Simulated engines (e.g. pg-mem) do not implement pg_advisory_lock
    }

    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRes = await lockClient.query(
      'SELECT version, checksum FROM schema_migrations'
    );
    const appliedMap = new Map(
      appliedRes.rows.map((r) => [r.version, r.checksum])
    );

    const appliedNow = [];

    for (const file of files) {
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      const checksum = sha256(sql);
      const existing = appliedMap.get(file);

      if (existing) {
        if (existing !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${file}: expected ${existing}, got ${checksum}`
          );
        }
        continue;
      }

      await withTransaction(pool, async (tx) => {
        await tx.query(sql);
        await tx.query(
          'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
          [file, checksum]
        );
      });

      appliedNow.push(file);
    }

    return { appliedNow, totalMigrations: files.length };
  } finally {
    if (lockAcquired) {
      await lockClient
        .query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY])
        .catch(() => {});
    }
    lockClient.release();
  }
}
