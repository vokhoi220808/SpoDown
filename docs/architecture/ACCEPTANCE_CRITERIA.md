# Acceptance Criteria — SpoDown Studio Pro 2.0

Migration is accepted **only** when every phase gate and end-state requirement below is verified by real execution evidence:

## Phase 0 Gate (Current)
- [x] Full repository files, `data/*.json`, `downloads/`, lockfile, and `npm audit` inspected.
- [x] Baseline latencies, cold startup, memory usage, and file metrics measured and recorded.
- [x] All 10 architecture documents generated under `docs/architecture/`.
- [x] User reviewed and approved the Phase 0 findings, architectural decisions, and migration plan.

## Phase 1 — Cloud Foundation
- [x] Git repository initialized with baseline checkpoint (`v1.0-legacy-baseline`) and `.env.example` (no real secrets).
- [x] Frontend (`apps/web`) builds cleanly via Vite (`npm run build:web`) and connects to configurable `VITE_API_BASE_URL` (ready for Vercel staging).
- [x] API (`apps/api`) serves `/api/v2/health/live`, `/api/v2/health/ready`, `/api/v2/*` + legacy `/api/*`, environment-driven CORS, `X-Request-Id`, and graceful shutdown (ready for Railway staging).
- [x] `npm test` (8 unit tests covering URL/SSRF validation, filename sanitization, media options, error envelopes, CORS, v2 health, and graceful shutdown) passes.

## Phase 2 — Database & Auth
- [x] Versioned PostgreSQL schema (`001_initial_schema.sql`) and Supabase RLS policies (`002_rls_policies.sql`) authored in `packages/database/migrations/`.
- [x] Legacy JSON migration utility (`scripts/migrate-json-to-pg.js`) creates verified backup, imports valid records transactionally, quarantines orphaned/malformed items, and supports rollback (verified in simulated PostgreSQL via `pg-mem`).
- [x] Supabase Auth JWT/JWKS verification + RBAC (`@spodown/auth`) + client Auth UI (`apps/web/src/modules/auth.js`) implemented.
- [x] Security tests (`tests/security/auth-isolation.test.js`) verify User A cannot read, modify, cancel, or delete User B's data, and RBAC blocks privilege escalation (verified in simulated PostgreSQL via `pg-mem`; live Supabase RLS check pending staging `DATABASE_URL`).

## Phase 3 — Queue, Workers & Storage
- [x] Queue topologies (`@spodown/queue`), 13-state job state machine, distributed rate limiter, Pub/Sub + replay event broker, and PostgreSQL-to-BullMQ outbox reconciliation implemented across all 7 queues (`source-analysis`, `media-acquisition`, `audio-processing`, `metadata-processing`, `exports`, `playlist-sync`, `cleanup`). Outbox recovery verified in `[Simulated PG + BullMQ Outbox]`; live Redis execution pending staging `REDIS_URL`.
- [x] Isolated worker service (`apps/worker`) + `infra/docker/worker.Dockerfile` + `infra/railway/worker.railway.toml` implemented with sandbox cleanup, `/health` probe, and graceful `SIGTERM` drain (`worker.close()`).
- [x] Media verification & integrity suite (`@spodown/media`) implements lossy-to-lossless provenance honesty, title/artist/duration match scoring, DRM/anti-bot policy guards, FFmpeg output stream/codec verification, and `yazl` streaming ZIP archives (verified end-to-end with real `ffmpeg-static`).
- [x] Private Cloudflare R2 storage lifecycle (`@spodown/storage`) uses UUID object keys (`private-media`, `artwork-cache`, `temporary-jobs`, `exports`, `backups`), SHA-256 verification, and short-lived presigned URLs enforcing ownership (`GET /api/v2/media/:mediaId/{download-url,stream-url}`, `POST /api/v2/exports/zip`, `POST /api/v2/media/:mediaId/trim`), verified in `[Simulated PG + Simulated R2]`; live R2 bucket CORS/Range check pending staging `R2_*` credentials.
- [x] Durable SSE event replay (`GET /api/v2/jobs/:jobId/events`) supports `Last-Event-ID` recovery over PostgreSQL `job_events` and broker replay buffers (verified via integration HTTP test).

## Phase 4 — Security, Performance & Operations
- [x] Security hardening & automated tests (`tests/security/phase4-security-hardening.test.js`) pass: SSRF matrix blocked (400), path traversal & template sanitization, hardened security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Resource-Policy`, `Permissions-Policy`), log secret redaction, daily quota enforcement (`429`), BOLA isolation, and admin RBAC checks (`403` for standard users).
- [x] Concurrent load benchmark (`tests/performance/load-benchmark.test.js`) executed at 10, 50, and 100 concurrent users in `[Simulated PG + R2]` (`100%` HTTP 200, `0` 5xx errors, `p95` `238.23ms` / `528.15ms` / `440.85ms`, within `< 2000ms` SLO). Live staging load verification against external PostgreSQL/Redis pending deployment.
- [x] Structured JSON logging with secret redaction, request latency metrics + Prometheus exporter (`@spodown/observability`), SLO alerting, and authenticated admin diagnostics/audit/outbox endpoints (`/api/v2/admin/{diagnostics,metrics,audit-logs,reconcile-outbox}`) operational.
- [x] Logical database backup/restore CLI & SHA-256 tamper verification (`scripts/backup-restore-db.js`, `docs/operations/BACKUP_RESTORE.md`, `docs/operations/RUNBOOKS.md`) verified in an isolated simulated PostgreSQL + R2 drill.

## Phase 5 — Production Release
- [x] GitHub Actions CI/CD pipelines authored (`.github/workflows/ci.yml`, `deploy-staging.yml`, `deploy-production.yml`) covering lint, unit, integration, security, performance, E2E tests, Docker build checks (`api.Dockerfile`, `worker.Dockerfile`), pre-deploy backup, and DB migrations (`scripts/run-migrations.js`).
- [x] Staging and production isolation architecture, Cloudflare R2 Web Audio CORS policy, and rollback procedures documented (`docs/deployment/STAGING_PRODUCTION_SETUP.md`, `docs/deployment/ROLLBACK_PLAN.md`).
- [x] End-to-end cloud user journey (`tests/e2e/cloud-smoke.test.js`) verified cleanly across Vite build, API v2, Auth JWT, BullMQ queue contract, real FFmpeg transcoding, simulated R2 presigned URLs, SSE replay, and `yazl` ZIP export.
- [ ] Live cloud cutover sign-off: pending user provisioning of production secrets (`VERCEL_*`, `RAILWAY_TOKEN`, live `SUPABASE_*`, `REDIS_URL`, `R2_*`) in GitHub Environments.
