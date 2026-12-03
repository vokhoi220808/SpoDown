import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { newDb } from 'pg-mem';
import { createTrackWithMedia, ensureProfile, runMigrations } from '@spodown/database';
import { createServerApp } from '../../server/index.js';

const TEST_JWT_SECRET = 'test-super-secret-signing-key-for-phase2-security-tests';
const TEST_ISSUER = 'https://test.supabase.co/auth/v1';

async function signTestJwt({ sub, email, expiresIn = '1h' }) {
  const key = new TextEncoder().encode(TEST_JWT_SECRET);
  return new SignJWT({ email, role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(TEST_ISSUER)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

test('[Simulated PostgreSQL] Auth JWT verification, RBAC, and strict multi-user isolation', async () => {
  const mem = newDb({ autoCreateForeignKeyIndices: true, noAstCoverageCheck: true });
  const { Pool } = mem.adapters.createPg();
  const dbPool = new Pool();
  await runMigrations(dbPool, { includeRls: false });

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();
  const adminId = crypto.randomUUID();

  await ensureProfile(dbPool, { id: userA, email: 'a@example.com', role: 'user' });
  await ensureProfile(dbPool, { id: userB, email: 'b@example.com', role: 'user' });
  await ensureProfile(dbPool, { id: adminId, email: 'admin@example.com', role: 'admin' });

  const tokenA = await signTestJwt({ sub: userA, email: 'a@example.com' });
  const tokenB = await signTestJwt({ sub: userB, email: 'b@example.com' });
  const tokenAdmin = await signTestJwt({ sub: adminId, email: 'admin@example.com' });
  const expiredToken = await signTestJwt({ sub: userA, email: 'a@example.com', expiresIn: '-10s' });

  const instance = createServerApp({
    dbPool,
    jwtConfig: () => ({
      supabaseUrl: 'https://test.supabase.co',
      jwtSecret: TEST_JWT_SECRET,
    }),
  });
  const server = await instance.start(0, '127.0.0.1');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Readiness reports connected DB
    const readyRes = await fetch(`${baseUrl}/api/v2/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyJson = await readyRes.json();
    assert.equal(readyJson.data.database, 'connected');

    // 2. Unauthenticated & expired tokens rejected with 401
    for (const ep of ['/api/v2/auth/me', '/api/v2/tracks', '/api/v2/playlists', '/api/v2/jobs']) {
      const r1 = await fetch(`${baseUrl}${ep}`);
      assert.equal(r1.status, 401, `Expected 401 for unauthenticated ${ep}`);

      const r2 = await fetch(`${baseUrl}${ep}`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(r2.status, 401, `Expected 401 for expired JWT on ${ep}`);
    }

    // 3. User A creates track, playlist, and job
    const { trackId: trackA } = await createTrackWithMedia(dbPool, userA, {
      title: 'Private Song A',
      artistName: 'Artist A',
      objectKey: `private/${userA}/a.mp3`,
      originalFilename: 'a.mp3',
    });

    const plCreate = await fetch(`${baseUrl}/api/v2/playlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ name: 'User A Secret Mix' }),
    });
    assert.equal(plCreate.status, 201);
    const plAId = (await plCreate.json()).data.playlist.id;

    const jobCreate = await fetch(`${baseUrl}/api/v2/jobs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        mockCollection: {
          url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
          name: 'Test Mix',
          platform: 'spotify',
          tracks: [{ index: 1, id: 't1', title: 'Track 1', artist: 'Artist 1', durationMs: 180000 }],
        },
      }),
    });
    assert.equal(jobCreate.status, 202);
    const jobAId = (await jobCreate.json()).data.jobId;

    // 4. User B CANNOT read, cancel, edit, or delete ANY of User A's resources
    const bJobGet = await fetch(`${baseUrl}/api/v2/jobs/${jobAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(bJobGet.status, 404);

    const bJobCancel = await fetch(`${baseUrl}/api/v2/jobs/${jobAId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(bJobCancel.status, 404);

    const bPlGet = await fetch(`${baseUrl}/api/v2/playlists/${plAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(bPlGet.status, 404);

    const bPlDel = await fetch(`${baseUrl}/api/v2/playlists/${plAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(bPlDel.status, 404);

    const bTrackPatch = await fetch(`${baseUrl}/api/v2/tracks/${trackA}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`,
      },
      body: JSON.stringify({ title: 'Hacked Title' }),
    });
    assert.equal(bTrackPatch.status, 404);

    // 5. RBAC: Regular User A cannot access admin diagnostics (403); Admin can (200)
    const userAdminDiag = await fetch(`${baseUrl}/api/v2/admin/diagnostics`, {
      headers: { Authorization: `Bearer ${tokenA}`, 'X-User-Role': 'admin' },
    });
    assert.equal(userAdminDiag.status, 403);

    const adminDiag = await fetch(`${baseUrl}/api/v2/admin/diagnostics`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.equal(adminDiag.status, 200);

    // 6. Account soft deletion & audit log
    const delAcc = await fetch(`${baseUrl}/api/v2/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delAcc.status, 200);
  } finally {
    await instance.shutdown('SIGTERM');
  }
});
