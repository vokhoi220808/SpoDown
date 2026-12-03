import assert from 'node:assert/strict';
import test from 'node:test';
import { isOriginAllowed } from '../../apps/api/src/middleware/cors.js';
import { createServerApp } from '../../server/index.js';

test('CORS allowlist handles dev localhost, explicit origins, and Vercel previews', () => {
  const prevOrigin = process.env.CORS_ORIGIN;
  process.env.CORS_ORIGIN = 'https://spodown.example.com';

  assert.equal(
    isOriginAllowed('https://spodown.example.com', { NODE_ENV: 'production' }),
    true
  );
  assert.equal(
    isOriginAllowed('https://evil.example.com', { NODE_ENV: 'production' }),
    false
  );
  assert.equal(
    isOriginAllowed('http://localhost:5173', { NODE_ENV: 'development' }),
    true
  );
  assert.equal(
    isOriginAllowed('https://spodown-studio-git-feat.vercel.app', {
      NODE_ENV: 'production',
      ALLOW_VERCEL_PREVIEWS: 'true',
      VERCEL_PROJECT_SLUG: 'spodown-studio',
    }),
    true
  );

  if (prevOrigin === undefined) delete process.env.CORS_ORIGIN;
  else process.env.CORS_ORIGIN = prevOrigin;
});

test('API foundation serves /api/v2 health, requestId, SSRF errors, legacy health, and graceful shutdown', async () => {
  const instance = createServerApp();
  const server = await instance.start(0, '127.0.0.1');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. V2 Liveness & Request-ID propagation
    const liveRes = await fetch(`${baseUrl}/api/v2/health/live`, {
      headers: { 'X-Request-Id': 'test-req-1234' },
    });
    assert.equal(liveRes.status, 200);
    assert.equal(liveRes.headers.get('x-request-id'), 'test-req-1234');
    const liveJson = await liveRes.json();
    assert.equal(liveJson.data.status, 'alive');
    assert.equal(liveJson.requestId, 'test-req-1234');

    // 2. V2 Readiness
    const readyRes = await fetch(`${baseUrl}/api/v2/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyJson = await readyRes.json();
    assert.equal(readyJson.data.status, 'ready');

    // 3. Legacy health compatibility
    const legacyHealth = await fetch(`${baseUrl}/api/health`);
    assert.equal(legacyHealth.status, 200);
    const legacyJson = await legacyHealth.json();
    assert.equal(legacyJson.ok, true);

    // 4. V2 Inspect SSRF rejection with standardized error envelope
    const ssrfRes = await fetch(`${baseUrl}/api/v2/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
    });
    assert.equal(ssrfRes.status, 400);
    const ssrfJson = await ssrfRes.json();
    assert.equal(ssrfJson.error.code, 'VALIDATION_ERROR');
    assert.ok(ssrfJson.error.requestId);

    // 5. V2 server-info
    const infoRes = await fetch(`${baseUrl}/api/v2/server-info`);
    assert.equal(infoRes.status, 200);
    const infoJson = await infoRes.json();
    assert.equal(infoJson.data.apiVersion, 'v2');

    // 6. Graceful shutdown transitions readiness to shutting_down cleanly
    await instance.shutdown('SIGTERM');
    assert.equal(instance.runtimeState.isShuttingDown, true);
  } finally {
    await instance.shutdown('SIGTERM');
  }
});
