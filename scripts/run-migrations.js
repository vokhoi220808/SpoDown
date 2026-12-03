import { closeDbPool, getDbPool, runMigrations } from '@spodown/database';

async function main() {
  const pool = getDbPool();
  if (!pool) {
    console.error('DATABASE_URL is not configured; aborting migration.');
    process.exit(1);
  }

  try {
    const applied = await runMigrations(pool, {
      includeRls: process.env.SKIP_RLS_MIGRATIONS !== 'true',
    });
    console.log(
      JSON.stringify({
        ok: true,
        appliedCount: applied.length,
        appliedFiles: applied,
      })
    );
  } finally {
    await closeDbPool();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
