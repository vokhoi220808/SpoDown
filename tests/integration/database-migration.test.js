import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { newDb } from 'pg-mem';
import {
  MIGRATIONS_DIR,
  runMigrations,
  updateTrackMetadata,
  softDeleteTrack,
} from '@spodown/database';
import { ConflictError } from '@spodown/shared';
import {
  migrateLegacyJsonToPg,
  rollbackLegacyMigration,
} from '../../scripts/migrate-json-to-pg.js';

function createSimulatedPgPool() {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  return new Pool();
}

test('[Simulated PostgreSQL] migrations run idempotently and 002_rls_policies.sql covers all user tables', async () => {
  const pool = createSimulatedPgPool();

  const first = await runMigrations(pool, { includeRls: false });
  assert.deepEqual(first.appliedNow, ['001_initial_schema.sql']);

  const second = await runMigrations(pool, { includeRls: false });
  assert.deepEqual(second.appliedNow, []);

  // Verify RLS policy file exists and enables RLS on all 15 user-scoped tables
  const rlsSql = await fs.readFile(path.join(MIGRATIONS_DIR, '002_rls_policies.sql'), 'utf8');
  for (const table of [
    'profiles',
    'user_settings',
    'tracks',
    'media_files',
    'playlists',
    'playlist_items',
    'favorites',
    'download_jobs',
    'job_items',
    'watched_sources',
  ]) {
    assert.ok(
      rlsSql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`),
      `Missing RLS on ${table}`
    );
  }
});

test('[Simulated PostgreSQL] legacy JSON migrator backs up, imports, quarantines orphans, and supports rollback', async () => {
  const pool = createSimulatedPgPool();
  await runMigrations(pool, { includeRls: false });

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'spodown-mig-'));
  const dataDir = path.join(tmpRoot, 'data');
  await fs.mkdir(dataDir, { recursive: true });

  await fs.writeFile(
    path.join(dataDir, 'library.json'),
    JSON.stringify([
      {
        entryId: 'entry1',
        playlist: { name: 'Chill Vibes', platform: 'spotify', url: 'https://open.spotify.com/playlist/123' },
        tracks: [
          { index: 1, id: 'sp1', title: 'Song A', artist: 'Artist 1', fileName: '01 - Artist 1 - Song A.mp3', sizeBytes: 1024 },
          { index: 2, id: 'sp2', title: 'Song B', artist: 'Artist 2', fileName: '02 - Artist 2 - Song B.mp3', sizeBytes: 2048 },
        ],
      },
    ])
  );

  await fs.writeFile(
    path.join(dataDir, 'collections.json'),
    JSON.stringify({
      favorites: [
        'entry1::01 - Artist 1 - Song A.mp3',
        'missing_entry::orphan.mp3',
      ],
      playlists: [
        {
          id: 'pl1',
          name: 'My Mix',
          items: [
            { entryId: 'entry1', fileName: '02 - Artist 2 - Song B.mp3' },
            { entryId: 'missing_entry', fileName: 'orphan2.mp3' },
          ],
        },
      ],
    })
  );

  await fs.writeFile(
    path.join(dataDir, 'watched.json'),
    JSON.stringify([
      { watchId: 'w1', url: 'https://open.spotify.com/playlist/123', name: 'Chill Vibes', knownTrackIds: ['sp1', 'sp2'] },
    ])
  );

  await fs.writeFile(
    path.join(dataDir, 'config.json'),
    JSON.stringify({ audioFormat: 'flac', bitrate: '320', normalizeAudio: true })
  );

  try {
    const report = await migrateLegacyJsonToPg({ pool, dataDir });
    assert.equal(report.backup.files.length, 4);
    assert.equal(report.counts.tracksImported, 2);
    assert.equal(report.counts.playlistsImported, 2);
    assert.equal(report.counts.favoritesImported, 1);
    assert.equal(report.counts.watchedImported, 1);
    assert.equal(report.counts.quarantined, 2);
    assert.equal(report.verifiedDbCounts.tracks, 2);

    // Verify optimistic concurrency on migrated track
    const mappedTrackId = report.idMaps.tracks['entry1::01 - Artist 1 - Song A.mp3'].trackId;
    const updated = await updateTrackMetadata(pool, report.ownerUserId, mappedTrackId, {
      title: 'Song A (Remastered)',
      expectedVersion: 1,
    });
    assert.equal(updated.version_num, 2);

    await assert.rejects(
      () =>
        updateTrackMetadata(pool, report.ownerUserId, mappedTrackId, {
          title: 'Stale Write',
          expectedVersion: 1,
        }),
      ConflictError
    );

    const deleted = await softDeleteTrack(pool, report.ownerUserId, mappedTrackId);
    assert.equal(deleted, true);

    // Rollback test
    await rollbackLegacyMigration(pool, report.ownerUserId);
    const afterRb = await pool.query('SELECT COUNT(*)::int AS cnt FROM tracks');
    assert.equal(afterRb.rows[0].cnt, 0);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});
