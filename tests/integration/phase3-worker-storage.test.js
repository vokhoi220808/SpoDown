import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import {
  createDownloadJob,
  ensureProfile,
  getUserJob,
  runMigrations,
} from '@spodown/database';
import {
  assertValidJobTransition,
  canTransitionJobState,
  createJobEventBroker,
  enqueueJobWithOutbox,
  QUEUE_NAMES,
  reconcilePendingJobs,
} from '@spodown/queue';
import {
  authorizeAndPresignMedia,
  buildPrivateMediaKey,
  createMemoryStorageDriver,
} from '@spodown/storage';
import {
  assertAuthorizedAcquisitionPolicy,
  classifyAudioProvenance,
  runFfmpeg,
  scoreAudioMatch,
  selectBestAudioMatch,
  verifyProcessedAudioFile,
} from '@spodown/media';
import { JOB_STATES } from '@spodown/shared';
import {
  processDownloadJob,
  processExportZipJob,
  processTrimMediaJob,
} from '../../apps/worker/src/processors.js';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'phase3-test-signing-key-with-sufficient-entropy-12345';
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

async function createSimulatedDb() {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  await runMigrations(pool, { includeRls: false });
  return pool;
}

async function generateToneWav(outPath, durationSec = 1.6) {
  await runFfmpeg([
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:duration=${durationSec}`,
    '-ar',
    '44100',
    '-ac',
    '2',
    outPath,
  ]);
}

test('Phase 3: Job state machine enforces valid transitions', () => {
  assert.equal(canTransitionJobState(JOB_STATES.QUEUED, JOB_STATES.RESOLVING), true);
  assert.equal(canTransitionJobState(JOB_STATES.UPLOADING, JOB_STATES.COMPLETED), true);
  assert.equal(canTransitionJobState(JOB_STATES.COMPLETED, JOB_STATES.DOWNLOADING), false);
  assert.throws(
    () => assertValidJobTransition(JOB_STATES.COMPLETED, JOB_STATES.DOWNLOADING),
    /Chuyển trạng thái job không hợp lệ/
  );
});

test('Phase 3: Audio provenance, matching confidence, and acquisition policy', () => {
  const upconvert = classifyAudioProvenance({
    sourceCodec: 'opus',
    sourceBitrateKbps: 160,
    targetFormat: 'flac',
  });
  assert.equal(upconvert.isLosslessOrigin, false);
  assert.equal(upconvert.isUpconversionFromLossy, true);
  assert.ok(upconvert.note.includes('FLAC'));

  const lossless = classifyAudioProvenance({
    sourceCodec: 'flac',
    sourceBitrateKbps: 900,
    targetFormat: 'flac',
  });
  assert.equal(lossless.isLosslessOrigin, true);
  assert.equal(lossless.isUpconversionFromLossy, false);

  const goodMatch = scoreAudioMatch(
    { title: 'The Nights', artist: 'Avicii', durationMs: 176000 },
    { title: 'Avicii - The Nights (Official Audio)', artist: 'Avicii', durationSec: 176 }
  );
  const remixMatch = scoreAudioMatch(
    { title: 'The Nights', artist: 'Avicii', durationMs: 176000 },
    { title: 'Avicii - The Nights (Sped Up Live Remix)', artist: 'Random', durationSec: 130 }
  );
  assert.ok(goodMatch.score > remixMatch.score);
  assert.equal(goodMatch.confidence, 'high');
  assert.equal(remixMatch.ambiguous, true);

  const selection = selectBestAudioMatch(
    { title: 'The Nights', artist: 'Avicii', durationMs: 176000 },
    [
      { title: 'Avicii - The Nights (Cover)', artist: 'Someone', durationSec: 180 },
      { title: 'Avicii - The Nights', artist: 'Avicii', durationSec: 176 },
    ]
  );
  assert.equal(selection.best.candidate.artist, 'Avicii');
  assert.equal(selection.ambiguous, false);

  assert.throws(
    () => assertAuthorizedAcquisitionPolicy({ drmProtected: true }),
    (err) => err.code === 'DRM_PROTECTED_SOURCE'
  );
  assert.throws(
    () => assertAuthorizedAcquisitionPolicy({ antiBotBlocked: true }),
    (err) => err.code === 'ANTI_BOT_CHALLENGE'
  );
});

test('[Simulated PG + BullMQ Outbox] Pending queued jobs reconcile idempotently', async () => {
  const dbPool = await createSimulatedDb();
  const userId = crypto.randomUUID();
  await ensureProfile(dbPool, { id: userId, email: 'outbox@example.com' });

  const job = await createDownloadJob(dbPool, userId, {
    sourceUrl: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
    collectionName: 'Outbox Test',
    items: [{ index: 1, title: 'Outbox Track', artist: 'Tester', durationMs: 2000 }],
  });

  // Backdate updated_at past grace window
  await dbPool.query(
    `UPDATE download_jobs SET updated_at = NOW() - INTERVAL '30 seconds' WHERE id = $1`,
    [job.id]
  );

  // When BullMQ/Redis is unavailable, enqueueJobWithOutbox degrades safely
  const downEnqueue = await enqueueJobWithOutbox(null, { jobRecord: job });
  assert.equal(downEnqueue.enqueued, false);

  const storedJobs = new Map();
  const mockRegistry = {
    get() {
      return {
        async getJob(id) {
          return storedJobs.get(id) || null;
        },
      };
    },
    async enqueue(_queueName, _jobName, data, opts) {
      const id = opts.jobId;
      storedJobs.set(id, { id, data });
      return { id };
    },
  };

  const firstRun = await reconcilePendingJobs({
    pool: dbPool,
    queueRegistry: mockRegistry,
    minAgeSeconds: 5,
  });
  assert.equal(firstRun.requeued, 1);

  const secondRun = await reconcilePendingJobs({
    pool: dbPool,
    queueRegistry: mockRegistry,
    minAgeSeconds: 5,
  });
  assert.equal(secondRun.requeued, 0);
  assert.equal(secondRun.skipped, 1);
});

test('[Simulated PG + Simulated R2 + Real FFmpeg] Download worker pipeline, Last-Event-ID SSE replay, ZIP export & trim', async () => {
  const dbPool = await createSimulatedDb();
  const storageClient = createMemoryStorageDriver();
  const eventBroker = createJobEventBroker();
  const userId = crypto.randomUUID();
  await ensureProfile(dbPool, { id: userId, email: 'worker@example.com' });
  const token = await signTestJwt({ sub: userId, email: 'worker@example.com' });

  // Create real audio WAV fixture using bundled ffmpeg-static
  const tmpFixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spodown-p3-fixture-'));
  const wavFixturePath = path.join(tmpFixtureDir, 'tone.wav');
  await generateToneWav(wavFixturePath, 1.6);

  try {
    const job = await createDownloadJob(dbPool, userId, {
      sourceUrl: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
      collectionName: 'Real FFmpeg Test Album',
      audioFormat: 'mp3',
      bitrate: '192',
      embedLyrics: false,
      normalizeAudio: true,
      items: [
        {
          index: 1,
          id: 'sp-tone-1',
          title: 'Synthetic Sine',
          artist: 'Studio Test',
          album: 'Signals',
          durationMs: 1600,
        },
      ],
    });

    const result = await processDownloadJob({
      jobData: {
        jobId: job.id,
        userId,
        fixtureInputPath: wavFixturePath,
        skipNetworkLyrics: true,
        skipDurationRatioCheck: true,
      },
      pool: dbPool,
      storageClient,
      eventBroker,
    });

    assert.equal(result.status, JOB_STATES.COMPLETED);
    assert.equal(result.completedItems, 1);
    assert.equal(result.failedItems, 0);
    assert.equal(result.createdMediaIds.length, 1);

    const mediaId = result.createdMediaIds[0];
    const expectedKey = buildPrivateMediaKey(userId, mediaId, 'mp3');
    const head = await storageClient.headObject({ key: expectedKey });
    assert.ok(head.sizeBytes > 1000, 'Uploaded MP3 must be non-empty');

    const persistedJob = await getUserJob(dbPool, userId, job.id);
    assert.equal(persistedJob.status, JOB_STATES.COMPLETED);
    assert.equal(persistedJob.items[0].media_file_id, mediaId);

    // Check output verification detects bogus empty file
    const bogusPath = path.join(tmpFixtureDir, 'empty.mp3');
    await fs.writeFile(bogusPath, Buffer.alloc(0));
    await assert.rejects(
      () => verifyProcessedAudioFile({ filePath: bogusPath, expectedFormat: 'mp3' }),
      (err) => err.code === 'AUDIO_OUTPUT_EMPTY'
    );

    // Verify presigned download URL flow
    const signed = await authorizeAndPresignMedia({
      pool: dbPool,
      storageClient,
      userId,
      mediaId,
    });
    assert.ok(signed.url.includes(expectedKey));
    assert.ok(signed.url.includes('X-Amz-Signature='));

    // Verify SSE Last-Event-ID replay through live HTTP server
    const instance = createServerApp({
      dbPool,
      storageClient,
      eventBroker,
      jwtConfig: () => ({
        supabaseUrl: 'https://test.supabase.co',
        jwtSecret: TEST_JWT_SECRET,
      }),
    });
    const server = await instance.start(0, '127.0.0.1');
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const sseRes = await fetch(`${baseUrl}/api/v2/jobs/${job.id}/events?snapshot=1`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Last-Event-ID': `${job.id}:2`,
        },
      });
      assert.equal(sseRes.status, 200);
      const sseBody = await sseRes.text();
      assert.ok(!sseBody.includes(`id: ${job.id}:1\n`), 'Should replay only after seq 2');
      assert.ok(!sseBody.includes(`id: ${job.id}:2\n`), 'Should replay only after seq 2');
      assert.ok(sseBody.includes(`id: ${job.id}:3\n`), 'Should replay seq 3+');
      assert.ok(sseBody.includes('event: job.completed'), 'Should include final completion event');

      // Verify ZIP export worker builds a real ZIP uploaded to simulated R2
      const zipResult = await processExportZipJob({
        jobData: {
          userId,
          mediaIds: [mediaId],
          filename: 'phase3-bundle.zip',
        },
        pool: dbPool,
        storageClient,
        eventBroker,
      });
      assert.equal(zipResult.entryCount, 1);
      assert.ok(zipResult.sizeBytes > 500);
      assert.ok(zipResult.url.includes('exports/'));
      const zipDownloadPath = path.join(tmpFixtureDir, 'out.zip');
      await storageClient.downloadToFile({ key: zipResult.objectKey, filePath: zipDownloadPath });
      const zipBytes = await fs.readFile(zipDownloadPath);
      assert.equal(zipBytes[0], 0x50); // 'P'
      assert.equal(zipBytes[1], 0x4b); // 'K'

      // Verify audio trim worker creates variant in simulated R2 + DB
      const trimResult = await processTrimMediaJob({
        jobData: {
          userId,
          mediaId,
          startSec: 0,
          endSec: 1,
          fadeIn: false,
          fadeOut: false,
        },
        pool: dbPool,
        storageClient,
      });
      assert.ok(trimResult.variantId);
      assert.ok(trimResult.sizeBytes > 500);
      const variantHead = await storageClient.headObject({ key: trimResult.objectKey });
      assert.equal(variantHead.sizeBytes, trimResult.sizeBytes);
    } finally {
      await instance.shutdown('TEST');
    }
  } finally {
    await fs.rm(tmpFixtureDir, { recursive: true, force: true });
    await eventBroker.close();
  }
});
