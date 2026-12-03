import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import {
  createDownloadJob,
  createTrackWithMedia,
  ensureProfile,
  runMigrations,
} from '@spodown/database';
import {
  buildPrivateMediaKey,
  buildTemporaryJobKey,
  createMemoryStorageDriver,
} from '@spodown/storage';
import { normalizeArchiveEntryPath } from '@spodown/media';
import { processCleanupJob } from '../../apps/worker/src/processors.js';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'phase3-r2-security-secret-key-xyz-9876543210';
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

test('[Simulated PG + Simulated R2] Cross-user R2 presigned URLs, trim, ZIP export, and SSE replay are blocked', async () => {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const dbPool = new Pool();
  await runMigrations(dbPool, { includeRls: false });

  const storageClient = createMemoryStorageDriver();

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();
  await ensureProfile(dbPool, { id: userA, email: 'ownera@example.com' });
  await ensureProfile(dbPool, { id: userB, email: 'attackerb@example.com' });

  const tokenA = await signTestJwt({ sub: userA, email: 'ownera@example.com' });
  const tokenB = await signTestJwt({ sub: userB, email: 'attackerb@example.com' });

  const mediaIdA = crypto.randomUUID();
  const objectKeyA = buildPrivateMediaKey(userA, mediaIdA, 'mp3');
  await storageClient.uploadBuffer({
    key: objectKeyA,
    buffer: Buffer.from('simulated-mp3-payload-owner-a'),
    contentType: 'audio/mpeg',
  });

  await createTrackWithMedia(dbPool, userA, {
    mediaId: mediaIdA,
    title: 'Owner A Private Track',
    artistName: 'Owner A',
    objectKey: objectKeyA,
    originalFilename: 'Owner A Private Track.mp3',
    format: 'mp3',
    sizeBytes: 29,
  });

  const jobA = await createDownloadJob(dbPool, userA, {
    sourceUrl: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
    collectionName: 'Owner A Private Job',
    items: [{ index: 1, title: 'Private', artist: 'Owner A', durationMs: 1000 }],
  });

  const instance = createServerApp({
    dbPool,
    storageClient,
    jwtConfig: () => ({
      supabaseUrl: 'https://test.supabase.co',
      jwtSecret: TEST_JWT_SECRET,
    }),
  });
  const server = await instance.start(0, '127.0.0.1');
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Owner A receives signed download & stream URLs
    const okRes = await fetch(`${baseUrl}/api/v2/media/${mediaIdA}/download-url`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.ok(okBody.data.url.includes(objectKeyA));

    // User B is blocked from Owner A's download URL, stream URL, trim, ZIP export, and SSE stream
    const dlAttack = await fetch(`${baseUrl}/api/v2/media/${mediaIdA}/download-url`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(dlAttack.status, 403);

    const streamAttack = await fetch(`${baseUrl}/api/v2/media/${mediaIdA}/stream-url`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(streamAttack.status, 403);

    const trimAttack = await fetch(`${baseUrl}/api/v2/media/${mediaIdA}/trim`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ startSec: 0, endSec: 5 }),
    });
    assert.equal(trimAttack.status, 403);

    const zipAttack = await fetch(`${baseUrl}/api/v2/exports/zip`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mediaIds: [mediaIdA] }),
    });
    assert.equal(zipAttack.status, 403);

    const sseAttack = await fetch(`${baseUrl}/api/v2/jobs/${jobA.id}/events?snapshot=1`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(sseAttack.status, 404);

    // Storage key & archive path traversal guards
    assert.throws(() => buildPrivateMediaKey('../escape', mediaIdA, 'mp3'));
    assert.equal(normalizeArchiveEntryPath('../../etc/passwd'), 'etc/passwd');

    // Cleanup worker removes expired temp objects without touching private-media
    const oldTempKey = buildTemporaryJobKey(jobA.id, 'artifact-old', 'tmp');
    await storageClient.uploadBuffer({ key: oldTempKey, buffer: Buffer.from('temp') });
    const mapEntry = storageClient.objects.get(`${storageClient.bucket}::${oldTempKey}`);
    mapEntry.lastModified = new Date(Date.now() - 48 * 3600 * 1000);

    const cleanupRes = await processCleanupJob({
      storageClient,
      maxAgeMs: 24 * 3600 * 1000,
    });
    assert.equal(cleanupRes.tempRes.deleted, 1);
    const privateStillExists = await storageClient.headObject({ key: objectKeyA });
    assert.equal(privateStillExists.exists, true);
  } finally {
    await instance.shutdown('TEST');
  }
});
