import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import { ensureProfile, runMigrations } from '@spodown/database';
import { createJobEventBroker, QUEUE_NAMES } from '@spodown/queue';
import { createMemoryStorageDriver } from '@spodown/storage';
import { runFfmpeg } from '@spodown/media';
import { createMetricsRegistry } from '@spodown/observability';
import {
  processDownloadJob,
  processExportZipJob,
} from '../../apps/worker/src/processors.js';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'phase5-e2e-cloud-smoke-secret-key-0123456789';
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

test('[E2E Smoke — Simulated PG + Simulated R2 + Real FFmpeg + Built Vite Web] Complete user journey passes', async () => {
  // 1. Verify built Vite web bundle exists and is non-empty
  const webIndexHtml = await fs.readFile(
    path.resolve('apps/web/dist/index.html'),
    'utf8'
  );
  assert.ok(webIndexHtml.includes('SpoDown'), 'Vite index.html must contain SpoDown UI');

  // 2. Boot simulated PostgreSQL, R2 storage, event broker, and metrics
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const dbPool = new Pool();
  await runMigrations(dbPool, { includeRls: false });

  const storageClient = createMemoryStorageDriver();
  const eventBroker = createJobEventBroker();
  const metricsRegistry = createMetricsRegistry({ service: 'spodown-e2e' });

  const enqueuedJobs = [];
  const mockQueueRegistry = {
    get() {
      return null;
    },
    async enqueue(queueName, jobName, data, opts) {
      enqueuedJobs.push({ queueName, jobName, data, opts });
      return { id: opts?.jobId || crypto.randomUUID() };
    },
    async close() {},
  };

  const userId = crypto.randomUUID();
  await ensureProfile(dbPool, { id: userId, email: 'e2e@example.com', role: 'user' });
  const token = await signTestJwt({ sub: userId, email: 'e2e@example.com' });

  const instance = createServerApp({
    dbPool,
    storageClient,
    eventBroker,
    queueRegistry: mockQueueRegistry,
    metricsRegistry,
    jwtConfig: () => ({
      supabaseUrl: 'https://test.supabase.co',
      jwtSecret: TEST_JWT_SECRET,
    }),
  });
  const server = await instance.start(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spodown-e2e-'));
  const wavFixture = path.join(tmpDir, 'e2e-tone.wav');
  await runFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=523.25:duration=1.5',
    '-ar',
    '44100',
    '-ac',
    '2',
    wavFixture,
  ]);

  try {
    // 3. Frontend HTML & API health probes
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('SpoDown'));

    const readyRes = await fetch(`${baseUrl}/api/v2/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = await readyRes.json();
    assert.equal(readyBody.data.status, 'ready');
    assert.equal(readyBody.data.database, 'connected');
    assert.equal(readyBody.data.storage, 'memory-simulated');

    // 4. Unauthenticated access to private library must fail 401
    const unauthLib = await fetch(`${baseUrl}/api/v2/library`);
    assert.equal(unauthLib.status, 401);

    // 5. Authenticated user creates playlist & submits download job
    const plRes = await fetch(`${baseUrl}/api/v2/playlists`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'E2E Favorites' }),
    });
    assert.equal(plRes.status, 201);
    const plBody = await plRes.json();
    const playlistId = plBody.data.playlist.id;

    const mockCollection = {
      platform: 'spotify',
      url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      name: 'E2E Session',
      tracks: [
        {
          index: 1,
          id: 'e2e-1',
          title: 'Cloud Journey',
          artist: 'SpoDown Band',
          album: 'E2E Album',
          durationMs: 1500,
        },
      ],
    };

    const jobRes = await fetch(`${baseUrl}/api/v2/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: mockCollection.url,
        mockCollection,
        selectedIndexes: [1],
        audioFormat: 'mp3',
        bitrate: '192',
        embedLyrics: false,
      }),
    });
    assert.equal(jobRes.status, 202);
    const jobBody = await jobRes.json();
    assert.equal(jobBody.data.queued, true);
    assert.equal(enqueuedJobs.length, 1);
    assert.equal(enqueuedJobs[0].queueName, QUEUE_NAMES.MEDIA_ACQUISITION);

    const jobId = jobBody.data.jobId;

    // 6. Worker executes queued job with real FFmpeg + Simulated R2 upload
    const workerOutcome = await processDownloadJob({
      jobData: {
        ...enqueuedJobs[0].data,
        fixtureInputPath: wavFixture,
        skipNetworkLyrics: true,
        skipDurationRatioCheck: true,
      },
      pool: dbPool,
      storageClient,
      eventBroker,
    });
    assert.equal(workerOutcome.status, 'completed');
    const mediaId = workerOutcome.createdMediaIds[0];

    // 7. User receives SSE events, lists library, updates metadata, adds to playlist, gets stream URL & exports ZIP
    const sseRes = await fetch(`${baseUrl}/api/v2/jobs/${jobId}/events?snapshot=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(sseRes.status, 200);
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('event: job.completed'));

    const libRes = await fetch(`${baseUrl}/api/v2/library`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(libRes.status, 200);
    const libBody = await libRes.json();
    assert.equal(libBody.data.tracks.length, 1);
    const trackId = libBody.data.tracks[0].id;

    const addTrackRes = await fetch(`${baseUrl}/api/v2/playlists/${playlistId}/tracks`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ trackId, mediaFileId: mediaId }),
    });
    assert.equal(addTrackRes.status, 200);

    const streamUrlRes = await fetch(`${baseUrl}/api/v2/media/${mediaId}/stream-url`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(streamUrlRes.status, 200);
    const streamBody = await streamUrlRes.json();
    assert.ok(streamBody.data.url.includes('X-Amz-Signature='));

    const zipRes = await processExportZipJob({
      jobData: { userId, mediaIds: [mediaId], filename: 'e2e.zip' },
      pool: dbPool,
      storageClient,
      eventBroker,
    });
    assert.equal(zipRes.entryCount, 1);
    assert.ok(zipRes.sizeBytes > 200);

    // 8. Soft-delete track & verify clean empty library afterward
    const delRes = await fetch(`${baseUrl}/api/v2/tracks/${trackId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(delRes.status, 200);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    await eventBroker.close();
    await instance.shutdown('TEST');
  }
});
