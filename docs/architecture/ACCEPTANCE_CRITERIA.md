# Acceptance Criteria — SpoDown Studio Pro 2.0

Migration is accepted **only** when every phase gate and end-state requirement below is verified by real execution evidence:

## Phase 0 Gate (Current)
- [x] Full repository files, `data/*.json`, `downloads/`, lockfile, and `npm audit` inspected.
- [x] Baseline latencies, cold startup, memory usage, and file metrics measured and recorded.
- [x] All 10 architecture documents generated under `docs/architecture/`.
- [ ] User reviews and approves the Phase 0 findings, architectural decisions, and migration plan.

## Phase 1 — Cloud Foundation
- [ ] Git repository initialized with baseline checkpoint and `.env.example` (no real secrets).
- [ ] Frontend (`apps/web`) builds cleanly and connects to configurable `API_BASE_URL` on Vercel staging.
- [ ] API (`apps/api`) runs on Railway staging with `/api/v2/health/live`, `/api/v2/health/ready`, and graceful shutdown.
- [ ] `npm test` (unit tests for URL validation, SSRF checks, filename sanitization, config validation) passes.

## Phase 2 — Database & Auth
- [ ] Versioned PostgreSQL schema deployed on Supabase with foreign keys, indexes, and RLS enabled.
- [ ] Legacy JSON migration script creates verified backup, imports valid records transactionally, quarantines orphaned/malformed items, and outputs audit report.
- [ ] Supabase Auth (register, login, logout, password reset, refresh) active; `requireAuth` and `requireRole` enforced.
- [ ] Security tests prove User A cannot read, modify, cancel, or delete User B's data.

## Phase 3 — Queue, Workers & Storage
- [ ] BullMQ + Redis/Valkey operational across `source-analysis`, `media-acquisition`, `audio-processing`, `metadata-processing`, `exports`, `playlist-sync`, `cleanup`.
- [ ] Media workers run isolated on Railway without blocking API responsiveness.
- [ ] Jobs survive API or worker restarts; stalled jobs recover safely.
- [ ] Files stored privately in Cloudflare R2; presigned URLs enforce ownership and support HTTP `Range` seeking + Web Audio CORS.
- [ ] SSE reconnection with `Last-Event-ID` recovers state within `< 5s`.

## Phase 4 — Security, Performance & Operations
- [ ] SSRF, path traversal, command injection, BOLA, and quota enforcement security tests pass.
- [ ] Load tests executed at 10, 50, and 100 concurrent users; SLO compliance measured and documented.
- [ ] Structured logging, metrics, alerting, and authenticated admin diagnostics operational.
- [ ] Backup & restore test executed cleanly in an isolated staging environment.

## Phase 5 — Production Release
- [ ] CI/CD GitHub Actions pipelines green (lint, unit, integration, security scan, E2E).
- [ ] Staging and production completely isolated (DB, Redis, R2 buckets, auth, secrets).
- [ ] Zero critical security or data-loss defects open; rollback runbooks verified.
