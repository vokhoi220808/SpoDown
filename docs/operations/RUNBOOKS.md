# SpoDown Studio Pro — Production Operations Runbooks

## 1. Health & Readiness Endpoints

| Service | Endpoint | Expected |
|---|---|---|
| Railway API (Liveness) | `GET /api/v2/health/live` | `200` `{ status: "alive" }` |
| Railway API (Readiness) | `GET /api/v2/health/ready` | `200` `{ status: "ready", database, redis, storage }` |
| Railway Worker | `GET :3001/health` | `200` `{ status: "ready", workersRegistered }` |

- `503` on `/api/v2/health/ready` indicates DB unreachable, Redis unreachable, or graceful `SIGTERM` drain in progress.

## 2. Authenticated Admin Diagnostics & Alerts

Requires Supabase JWT with `role = "admin"` (`profiles.role = 'admin'`):

- `GET /api/v2/admin/diagnostics` — Uptime, RSS/heap memory, HTTP percentiles (`p50Ms`, `p95Ms`, `p99Ms`), SLO alert checks (`HIGH_5XX_ERROR_RATE`, `HIGH_P95_LATENCY`). Never returns secrets or raw credentials.
- `GET /api/v2/admin/metrics?format=prometheus` — Prometheus exposition metrics for scraping.
- `GET /api/v2/admin/audit-logs?limit=50` — Recent security and presign audit trail.
- `POST /api/v2/admin/reconcile-outbox` — Triggers manual reconciliation of PostgreSQL `queued` jobs missing from BullMQ.

## 3. Incident Playbooks

### A. Stalled Download Jobs (`queued` without Worker progress)
1. Check Worker `/health` and Redis connectivity.
2. Call `POST /api/v2/admin/reconcile-outbox` (or restart Railway worker so its 15s outbox loop re-enqueues missed jobs idempotently using `job.id`).
3. Verify via `GET /api/v2/jobs/:jobId/events` that progress resumes cleanly.

### B. Sudden 5xx Spike or High Latency
1. Inspect `GET /api/v2/admin/diagnostics` alerts and structured JSON logs filtered by `level = "error"` and `requestId`.
2. Verify external dependencies (`Supabase PostgreSQL`, `Upstash/Railway Redis`, `Cloudflare R2`).
3. Roll back Railway deployment if regression occurred after a release.

### C. Suspected Secret Exposure / Token Leak
1. Rotate compromised secrets immediately in Railway/Vercel/Supabase/R2 dashboards (`SUPABASE_JWT_SECRET`, `R2_ACCESS_KEY_ID` + `R2_SECRET_ACCESS_KEY`, `SPOTIFY_CLIENT_SECRET`, `ADMIN_TOKEN`).
2. Inspect `audit_logs` via `GET /api/v2/admin/audit-logs` for suspicious presign or admin access spikes.
3. Temporary R2 presigned URLs expire within `300s`–`600s` automatically.
