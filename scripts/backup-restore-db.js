import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDbPool, getDbPool } from '@spodown/database';
import { buildBackupKey } from '@spodown/storage';

// Ordered parent-first for restore, reversed automatically for truncate/cleanup
export const BACKUP_TABLES = Object.freeze([
  'profiles',
  'user_settings',
  'tracks',
  'media_files',
  'media_variants',
  'playlists',
  'playlist_items',
  'favorites',
  'download_jobs',
  'job_items',
  'watched_sources',
  'sync_runs',
]);

function computeDigest(tablesObj) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(tablesObj), 'utf8')
    .digest('hex');
}

/**
 * Export consistent snapshot of all core application tables with SHA-256 verification digest.
 */
export async function exportDatabaseBackup({
  pool,
  storageClient = null,
  outputPath = null,
  backupId = crypto.randomUUID(),
} = {}) {
  const client = await pool.connect();
  const tables = {};
  const counts = {};

  try {
    await client.query('BEGIN');
    for (const table of BACKUP_TABLES) {
      const res = await client.query(`SELECT * FROM ${table}`);
      tables[table] = res.rows;
      counts[table] = res.rows.length;
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const digestSha256 = computeDigest(tables);
  const snapshot = {
    schemaVersion: '2.0',
    backupId,
    createdAt: new Date().toISOString(),
    digestSha256,
    counts,
    tables,
  };

  const jsonString = JSON.stringify(snapshot, null, 2);
  let objectKey = null;

  if (storageClient) {
    objectKey = buildBackupKey(backupId, 'json');
    await storageClient.uploadBuffer({
      key: objectKey,
      buffer: Buffer.from(jsonString, 'utf8'),
      contentType: 'application/json',
      metadata: { backupId, digestSha256 },
    });
  }

  if (outputPath) {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, jsonString, 'utf8');
  }

  return { backupId, digestSha256, counts, objectKey, outputPath, snapshot };
}

/**
 * Restore a snapshot into an isolated/target database after verifying its SHA-256 integrity digest.
 */
export async function restoreDatabaseBackup({
  pool,
  snapshot,
  truncateFirst = false,
} = {}) {
  if (!snapshot || !snapshot.tables || !snapshot.digestSha256) {
    throw new Error('Snapshot backup không hợp lệ hoặc thiếu digest.');
  }

  const actualDigest = computeDigest(snapshot.tables);
  if (actualDigest !== snapshot.digestSha256) {
    throw new Error(
      `Backup checksum mismatch: expected ${snapshot.digestSha256}, got ${actualDigest}`
    );
  }

  const client = await pool.connect();
  const restoredCounts = {};

  try {
    await client.query('BEGIN');

    if (truncateFirst) {
      for (const table of [...BACKUP_TABLES].reverse()) {
        await client.query(`DELETE FROM ${table}`);
      }
    }

    for (const table of BACKUP_TABLES) {
      const rows = Array.isArray(snapshot.tables[table]) ? snapshot.tables[table] : [];
      restoredCounts[table] = 0;
      if (rows.length === 0) continue;

      for (const row of rows) {
        const cols = Object.keys(row);
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        const values = cols.map((col) => {
          const v = row[col];
          if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
            return JSON.stringify(v);
          }
          return v;
        });
        await client.query(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
          values
        );
        restoredCounts[table] += 1;
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return {
    backupId: snapshot.backupId,
    digestVerified: true,
    restoredCounts,
  };
}

async function runCli() {
  const mode = process.argv[2];
  const fileArg = process.argv[3];
  const pool = getDbPool();
  if (!pool) {
    console.error('DATABASE_URL is not configured.');
    process.exit(1);
  }

  try {
    if (mode === 'backup') {
      const outPath =
        fileArg ||
        path.resolve('data', 'backups', `spodown-backup-${Date.now()}.json`);
      const res = await exportDatabaseBackup({ pool, outputPath: outPath });
      console.log(JSON.stringify({ ok: true, backupId: res.backupId, counts: res.counts, outPath }));
    } else if (mode === 'restore') {
      if (!fileArg) throw new Error('Specify snapshot JSON path: restore <file.json>');
      const raw = await fs.readFile(path.resolve(fileArg), 'utf8');
      const snapshot = JSON.parse(raw);
      const res = await restoreDatabaseBackup({
        pool,
        snapshot,
        truncateFirst: process.argv.includes('--truncate'),
      });
      console.log(JSON.stringify({ ok: true, ...res }));
    } else {
      console.log('Usage: node scripts/backup-restore-db.js <backup [out.json] | restore <file.json> [--truncate]>');
    }
  } finally {
    await closeDbPool();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
