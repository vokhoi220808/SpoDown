# Production Migration Plan — SpoDown Studio Pro 2.0

## 1. Proposed Target Architecture

```text
Browser / PWA (Vercel Static / Vite ES Modules)
   │  HTTPS + Bearer Auth (Supabase JWT) + SSE (Last-Event-ID)
   ▼
Railway API Service (Node.js ESM + Express /api/v2 + legacy compatibility)
   ├──▶ Supabase PostgreSQL (RLS + Pooled Connections, Durable Metadata/Jobs)
   ├──▶ Supabase Auth (JWT Verification, Users/Roles)
   ├──▶ Redis / Valkey (BullMQ Queues + SSE Pub/Sub + Distributed Rate Limiter)
   └──▶ Cloudflare R2 (Presigned GET/PUT URLs, Range Audio Streaming)
            ▲
            │  BullMQ Consumers (Isolated Resources)
Railway Worker Service (Docker: Node 22+ + Python 3 + yt-dlp + FFmpeg)
```

---

## 2. Detailed Migration Phases & Files Expected to Change

### Phase 0 — Audit & Design (Current Phase)
- Complete `docs/architecture/*.md` (10 documents).
- Initialize Git repository (`git init`) and create baseline tag `v1.0-legacy-baseline` upon approval.

### Phase 1 — Cloud Foundation & Monorepo Extraction
- **New/Changed Files:**
  - Root `package.json` (npm workspaces: `apps/web`, `apps/api`, `apps/worker`, `packages/*`)
  - `packages/shared/` (URL validators, SSRF guards, schemas, constants, error types)
  - `apps/web/` (modularized ES module version of `public/`, `vite.config.js`, `vercel.json`, CSP headers, env-aware `API_BASE_URL`)
  - `apps/api/` (refactored `server/` into `routes/`, `controllers/`, `services/`, `repositories/`, `middleware/`, `validators/`)
  - `infra/railway/`, `infra/vercel/`, `.env.example`, `/api/health/live`, `/api/health/ready`, graceful `SIGTERM`/`SIGINT` shutdown
- **Preservation:** Root `npm start` and `SpoDown.bat` continue running seamlessly.

### Phase 2 — Supabase PostgreSQL & Authentication
- **New/Changed Files:**
  - `packages/database/` (SQL migrations `001_init.sql`..`00N`, connection pooler, repositories)
  - `packages/auth/` (Supabase JWT verification, `requireAuth`, `requireRole`, ownership helpers)
  - `apps/web/src/auth/` (Login, Register, Reset Password, Session refresh UI)
  - `scripts/migrate-json-to-pg.js` (Transactional migrator for `data/*.json` + orphan reconciliation report + quarantine for malformed records + rollback)
- **Database Entities:** `profiles`, `user_settings`, `artists`, `albums`, `tracks`, `media_files`, `media_variants`, `playlists`, `playlist_items`, `favorites`, `download_jobs`, `job_items`, `job_events`, `watched_sources`, `sync_runs`, `share_links`, `access_grants`, `audit_logs`, `schema_migrations`.

### Phase 3 — Redis/Valkey + BullMQ + Railway Workers + Cloudflare R2
- **New/Changed Files:**
  - `packages/queue/` (BullMQ queues: `source-analysis`, `media-acquisition`, `audio-processing`, `metadata-processing`, `exports`, `playlist-sync`, `cleanup` + Redis Pub/Sub SSE broker)
  - `packages/storage/` (Cloudflare R2 S3-compatible client, presigned GET/PUT, lifecycle helpers, checksum verification)
  - `packages/media/` (Extracted `audioTools.js`, `downloader.js`, `lyrics.js`, `spotify.js`, `youtube.js`, output verifier)
  - `apps/worker/` (BullMQ worker entrypoint, heartbeat/lease management, `/tmp` sandbox cleanup)
  - `infra/docker/worker.Dockerfile`, `infra/docker/api.Dockerfile`

### Phase 4 — Security Hardening, Performance, Observability & CI/CD
- **New/Changed Files:**
  - `.github/workflows/` (`ci.yml`, `security.yml`, `deploy-staging.yml`, `deploy-prod.yml`)
  - `tests/unit/`, `tests/integration/`, `tests/e2e/`, `tests/security/`, `tests/performance/`
  - Structured logger (`pino` or lightweight JSON logger with secret redaction), Prometheus/JSON metrics endpoint, admin diagnostics screen, quota enforcement, backup/restore verification script.

### Phase 5 — Controlled Beta & Production Release
- Private beta on Staging -> production readiness review -> public beta rollout.

---

## 3. Database Migration & Rollback Approach
- **Migration:** Versioned forward-only SQL migrations tracked in `schema_migrations`; expand-migrate-contract pattern; JSON legacy files backed up to `data/backups/` before running `scripts/migrate-json-to-pg.js` (never deleted automatically).
- **Rollback:**
  - **Code:** Instant rollback via Vercel Deployment Promote and Railway Deployment Rollback.
  - **Database:** Pre-migration snapshot on Supabase + reversible migration scripts for additive phases; JSON legacy fallback switch retained until Phase 3 validation completes.

---

## 4. Estimated Operational Dependencies
1. **Vercel** (Frontend hosting + Preview environments).
2. **Railway** (2 services: `api` + `worker`, plus optionally managed Redis/Valkey or Upstash Redis).
3. **Supabase** (PostgreSQL database + Supabase Auth + automated backups).
4. **Cloudflare R2** (Private object storage + CORS configuration for Web Audio).
5. **GitHub Actions** (CI/CD pipeline & secret management).
6. **Optional Spotify Developer App** (Server env `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` for >100-track playlists).
