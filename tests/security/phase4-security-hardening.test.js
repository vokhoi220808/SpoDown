import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import {
  addTrackToPlaylist,
  createDownloadJob,
  createTrackWithMedia,
  createUserPlaylist,
  ensureProfile,
  listUserTracks,
  runMigrations,
  toggleUserFavorite,
} from '@spodown/database';
import { createLogger, createMetricsRegistry } from '@spodown/observability';
import { buildPrivateMediaKey, createMemoryStorageDriver } from '@spodown/storage';
import { sanitizeFileName, validateMediaOptions } from '@spodown/shared';
import {
  exportDatabaseBackup,
  restoreDatabaseBackup,
} from '../../scripts/backup-restore-db.js';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'phase4-security-hardening-secret-key-9988776655';
const TEST_ISSUER = 'https://test.supabase.co/auth/v1';

async function signTestJwt({ sub, email }) {
  const key = new TextEncoder().encode(TEST_JWT_SECRET);
  return new SignJWT({ email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(TEST_ISSUER)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
}

async function createSimDb() {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  await runMigrations(pool, { includeRls: false });
  return pool;
}

test('Phase 4: Structured logger redacts Bearer tokens, secrets, and presigned signatures', () => {
  const lines = [];
  const logger = createLogger({
    service: 'spodown-test',
    writeFn: (_line, entry) => lines.push(entry),
  });

  logger.info('auth.check', {
    authorization: 'Bearer secret.jwt.token',
    clientSecret: 'super-secret-value',
    nested: {
      presignedUrl: 'https://r2.example.com/file.mp3?X-Amz-Signature=deadbeef1234&expires=99',
    },
  });

  assert.equal(lines.length, 1);
  assert.equal(lines[0].authorization, '[REDACTED]');
  assert.equal(lines[0].clientSecret, '[REDACTED]');
  assert.ok(lines[0].nested.presignedUrl.includes('X-Amz-Signature=[REDACTED]'));
  assert.ok(!JSON.stringify(lines[0]).includes('deadbeef1234'));
});

test('Phase 4: Input hardening blocks command injection chars and unsafe template paths', () => {
  const cleaned = sanitizeFileName('../../evil$(whoami)`id`; rm -rf /');
  assert.ok(!cleaned.includes('..'));
  assert.ok(!cleaned.includes('/'));
  assert.ok(!cleaned.includes('\\'));

  assert.throws(() =>
    validateMediaOptions({ audioFormat: 'mp3', bitrate: '999' })
  );
  assert.throws(() =>
    validateMediaOptions({ audioFormat: 'exe', bitrate: '192' })
  );
});

test('[Simulated PG + R2] SSRF matrix, Quota 429 enforcement, Admin RBAC diagnostics & Prometheus metrics', async () => {
  const dbPool = await createSimDb();
  const storageClient = createMemoryStorageDriver();
  const metricsRegistry = createMetricsRegistry({ service: 'spodown-test-api' });

  const userId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  await ensureProfile(dbPool, { id: userId, email: 'quota@example.com', role: 'user' });
  await dbPool.query('UPDATE profiles SET quota_daily_jobs = 2 WHERE id = $1', [userId]);
  await ensureProfile(dbPool, { id: adminId, email: 'ops@example.com', role: 'admin' });

  const userToken = await signTestJwt({ sub: userId, email: 'quota@example.com' });
  const adminToken = await signTestJwt({ sub: adminId, email: 'ops@example.com' });

  const instance = createServerApp({
    dbPool,
    storageClient,
    metricsRegistry,
    jwtConfig: () => ({
      supabaseUrl: 'https://test.supabase.co',
      jwtSecret: TEST_JWT_SECRET,
    }),
  });
  const server = await instance.start(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. SSRF probes must be blocked cleanly (400 VALIDATION_ERROR)
    const ssrfPayloads = [
      'http://127.0.0.1:3000/api/v2/admin/diagnostics',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:3000/',
      'https://192.168.1.1/admin',
      'https://evil.example.org/payload.mp3',
      'file:///etc/passwd',
    ];
    for (const url of ssrfPayloads) {
      const r = await fetch(`${baseUrl}/api/v2/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      assert.equal(r.status, 400, `SSRF URL must fail with 400: ${url}`);
    }

    // Check hardened security headers on response
    const healthRes = await fetch(`${baseUrl}/api/v2/health/live`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('cross-origin-resource-policy'), 'same-site');
    assert.ok(healthRes.headers.get('permissions-policy'));

    // 2. Daily quota enforcement (quota_daily_jobs = 2 -> 3rd job must return 429)
    const mockCollection = {
      platform: 'spotify',
      url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      name: 'Quota Track',
      tracks: [{ index: 1, id: 't1', title: 'Track 1', artist: 'Artist', durationMs: 1000 }],
    };

    for (let i = 1; i <= 2; i += 1) {
      const jobRes = await fetch(`${baseUrl}/api/v2/jobs`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: mockCollection.url,
          mockCollection,
          selectedIndexes: [1],
        }),
      });
      assert.equal(jobRes.status, 202, `Job ${i} should succeed under quota`);
    }

    const overQuotaRes = await fetch(`${baseUrl}/api/v2/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: mockCollection.url,
        mockCollection,
        selectedIndexes: [1],
      }),
    });
    assert.equal(overQuotaRes.status, 429);

    // 3. RBAC enforcement on admin endpoints
    for (const ep of [
      '/api/v2/admin/diagnostics',
      '/api/v2/admin/metrics',
      '/api/v2/admin/audit-logs',
    ]) {
      const denied = await fetch(`${baseUrl}${ep}`, {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      assert.equal(denied.status, 403, `Non-admin blocked from ${ep}`);
    }

    const diagRes = await fetch(`${baseUrl}/api/v2/admin/diagnostics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(diagRes.status, 200);
    const diagBody = await diagRes.json();
    assert.ok(diagBody.data.metrics.http.totalRequests >= 10);
    assert.equal(diagBody.data.metrics.counters.jobs_created_total, 2);

    const promRes = await fetch(`${baseUrl}/api/v2/admin/metrics?format=prometheus`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(promRes.status, 200);
    const promText = await promRes.text();
    assert.ok(promText.includes('spodown_http_requests_total'));
    assert.ok(promText.includes('spodown_jobs_created_total'));

    const auditRes = await fetch(`${baseUrl}/api/v2/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(auditRes.status, 200);
    const auditBody = await auditRes.json();
    assert.ok(auditBody.data.logs.length >= 2);
  } finally {
    await instance.shutdown('TEST');
  }
});

test('[Simulated PG + R2] Database logical backup, tamper check, and isolated restore drill', async () => {
  const sourceDb = await createSimDb();
  const storageClient = createMemoryStorageDriver();

  const userId = crypto.randomUUID();
  await ensureProfile(sourceDb, { id: userId, email: 'backup@example.com' });

  const mediaId = crypto.randomUUID();
  const { trackId } = await createTrackWithMedia(sourceDb, userId, {
    mediaId,
    title: 'Backup Integrity Track',
    artistName: 'Resilience',
    objectKey: buildPrivateMediaKey(userId, mediaId, 'mp3'),
    originalFilename: 'Backup Integrity Track.mp3',
    format: 'mp3',
    sizeBytes: 4096,
  });
  const playlist = await createUserPlaylist(sourceDb, userId, { name: 'Disaster Recovery' });
  await addTrackToPlaylist(sourceDb, userId, playlist.id, trackId, mediaId);
  await toggleUserFavorite(sourceDb, userId, trackId);
  await createDownloadJob(sourceDb, userId, {
    sourceUrl: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
    collectionName: 'Backup Job',
    items: [{ index: 1, title: 'Item 1', artist: 'Resilience', durationMs: 2000 }],
  });

  const backup = await exportDatabaseBackup({ pool: sourceDb, storageClient });
  assert.equal(backup.counts.tracks, 1);
  assert.equal(backup.counts.media_files, 1);
  assert.equal(backup.counts.playlists, 1);
  assert.ok(backup.objectKey.startsWith('backups/'));

  // Verify tampered backup snapshot is rejected cleanly
  const tampered = structuredClone(backup.snapshot);
  tampered.tables.tracks[0].title = 'TAMPERED';
  const recoveryDb = await createSimDb();
  await assert.rejects(
    () => restoreDatabaseBackup({ pool: recoveryDb, snapshot: tampered }),
    /checksum mismatch/
  );

  // Restore untampered backup into fresh isolated recovery DB
  const restored = await restoreDatabaseBackup({
    pool: recoveryDb,
    snapshot: backup.snapshot,
  });
  assert.equal(restored.digestVerified, true);
  assert.equal(restored.restoredCounts.tracks, 1);
  assert.equal(restored.restoredCounts.media_files, 1);
  assert.equal(restored.restoredCounts.playlists, 1);

  const restoredTracks = await listUserTracks(recoveryDb, userId);
  assert.equal(restoredTracks.length, 1);
  assert.equal(restoredTracks[0].title, 'Backup Integrity Track');
});
