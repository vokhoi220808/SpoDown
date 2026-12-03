import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import {
  createTrackWithMedia,
  ensureProfile,
  runMigrations,
} from '@spodown/database';
import { createMetricsRegistry } from '@spodown/observability';
import { buildPrivateMediaKey, createMemoryStorageDriver } from '@spodown/storage';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'phase4-load-test-signing-key-abcdef1234567890';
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

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

async function runConcurrentBatch(concurrency, fn) {
  const t0 = performance.now();
  const results = await Promise.all(
    Array.from({ length: concurrency }, (_, idx) => fn(idx))
  );
  const totalElapsedMs = performance.now() - t0;
  return { results, totalElapsedMs };
}

test('[Simulated PG + R2] Concurrent API load benchmark across 10, 50, and 100 concurrent users', async (t) => {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const dbPool = new Pool();
  await runMigrations(dbPool, { includeRls: false });

  const storageClient = createMemoryStorageDriver();
  const metricsRegistry = createMetricsRegistry({ service: 'spodown-load-test' });

  // Seed 20 distinct user identities + tracks + R2 objects
  const users = [];
  for (let i = 0; i < 20; i += 1) {
    const uid = crypto.randomUUID();
    const email = `loaduser${i}@example.com`;
    await ensureProfile(dbPool, { id: uid, email, role: 'user' });
    const mediaId = crypto.randomUUID();
    const objectKey = buildPrivateMediaKey(uid, mediaId, 'mp3');
    await storageClient.uploadBuffer({
      key: objectKey,
      buffer: Buffer.from(`audio-${i}`),
      contentType: 'audio/mpeg',
    });
    await createTrackWithMedia(dbPool, uid, {
      mediaId,
      title: `Load Track ${i}`,
      artistName: `Artist ${i}`,
      objectKey,
      originalFilename: `Load Track ${i}.mp3`,
      format: 'mp3',
      sizeBytes: 64,
    });
    const token = await signTestJwt({ sub: uid, email });
    users.push({ uid, mediaId, token });
  }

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
    const startRssMb = process.memoryUsage().rss / (1024 * 1024);

    for (const tier of [10, 50, 100]) {
      const { results, totalElapsedMs } = await runConcurrentBatch(tier, async (idx) => {
        const u = users[idx % users.length];
        const r0 = performance.now();
        const endpoint =
          idx % 3 === 0
            ? `${baseUrl}/api/v2/health/ready`
            : idx % 3 === 1
              ? `${baseUrl}/api/v2/library`
              : `${baseUrl}/api/v2/media/${u.mediaId}/stream-url`;

        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${u.token}` },
        });
        await res.text();
        return {
          status: res.status,
          latencyMs: performance.now() - r0,
        };
      });

      const okCount = results.filter((r) => r.status === 200).length;
      const latencies = results.map((r) => r.latencyMs);
      const p50 = percentile(latencies, 50);
      const p95 = percentile(latencies, 95);
      const p99 = percentile(latencies, 99);
      const rps = Number(((tier / totalElapsedMs) * 1000).toFixed(1));

      t.diagnostic(
        `Tier=${tier} concurrent: ${okCount}/${tier} HTTP 200 | total=${totalElapsedMs.toFixed(1)}ms | rps=${rps} | p50=${p50}ms p95=${p95}ms p99=${p99}ms`
      );

      assert.equal(okCount, tier, `All ${tier} concurrent requests must return 200`);
      assert.ok(p95 < 2000, `Tier ${tier} p95 latency (${p95}ms) must stay under 2000ms SLO`);
    }

    const endRssMb = process.memoryUsage().rss / (1024 * 1024);
    const snap = metricsRegistry.getSnapshot();
    t.diagnostic(
      `Metrics summary: totalRequests=${snap.http.totalRequests}, errorRate5xx=${snap.http.errorRate5xx}, alerts=${snap.alerts.length}, rssDelta=${(endRssMb - startRssMb).toFixed(2)}MB`
    );

    assert.equal(snap.http.statusClasses['5xx'], 0);
    assert.ok(snap.http.totalRequests >= 160);
    assert.equal(snap.alerts.length, 0);
  } finally {
    await instance.shutdown('TEST');
  }
});
