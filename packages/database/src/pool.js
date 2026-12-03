import pg from 'pg';

const { Pool } = pg;

let sharedPool = null;

const TRANSIENT_PG_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08006', // connection_failure
  '08003', // connection_does_not_exist
]);

export function createDbPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) return null;
  const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
  return new Pool({
    connectionString,
    max: Math.max(2, Number(process.env.DB_POOL_MAX) || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: isLocal ? false : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' },
  });
}

export function getDbPool() {
  if (!sharedPool && process.env.DATABASE_URL) {
    sharedPool = createDbPool(process.env.DATABASE_URL);
  }
  return sharedPool;
}

export async function closeDbPool() {
  if (sharedPool) {
    const p = sharedPool;
    sharedPool = null;
    await p.end();
  }
}

export async function withRetry(fn, { maxAttempts = 3, baseDelayMs = 100 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const isTransient =
        TRANSIENT_PG_CODES.has(err?.code) ||
        err?.code === 'ECONNRESET' ||
        err?.code === 'ETIMEDOUT';
      if (!isTransient || attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
    }
  }
  throw lastErr;
}

export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function pingDatabase(pool = getDbPool()) {
  if (!pool) return { configured: false, ok: false };
  try {
    await pool.query('SELECT 1 AS ok');
    return { configured: true, ok: true };
  } catch (err) {
    return { configured: true, ok: false, error: err.message };
  }
}
