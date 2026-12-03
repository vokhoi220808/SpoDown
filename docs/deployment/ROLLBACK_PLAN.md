# SpoDown Studio Pro — Production Rollback Plan

## 1. Git Checkpoint Tags

Every transformation phase is tagged in Git for immediate verification or revert:

- `v1.0-legacy-baseline` — Original local monolith before cloud transformation.
- `v2.0-phase1-cloud-foundation` — Workspace structure, SSRF guards, v2 health, Vite frontend.
- `v2.0-phase2-database-auth` — PostgreSQL migrations, RLS policies, JWT/RBAC, legacy JSON migrator.
- `v2.0-phase3-queue-workers-storage` — BullMQ outbox, R2 presigned URLs, FFmpeg verifier, worker service.
- `v2.0-phase4-security-ops` — Structured logging, Prometheus metrics, load benchmarks, backup/restore CLI.
- `v2.0-phase5-production-release` — CI/CD GitHub Actions pipelines, E2E smoke tests, release docs.

## 2. Service-Level Rollback Procedures

1. **Vercel Frontend Rollback (< 30s)**:
   - Open Vercel Dashboard -> Deployments -> select the last known-good production deployment -> **Promote to Production** (or `npx vercel rollback`).
2. **Railway API / Worker Rollback (< 2m)**:
   - Open Railway service -> **Deployments** -> **Redeploy** the previous healthy build, OR re-run `.github/workflows/deploy-production.yml` with the prior release tag (`v2.0-phase4-security-ops` or previous `v2.x`).
   - Verify `/api/v2/health/ready` and worker `:3001/health` return `200 OK`.
3. **Database Rollback (Before Destructive Schema Changes)**:
   - Every production deploy takes a verified snapshot first (`npm run db:backup -- ./pre-deploy-backup.json`).
   - Restore against staging first to confirm SHA-256 verification and row parity, then execute `npm run db:restore -- ./pre-deploy-backup.json --truncate` during maintenance mode.
4. **Local Desktop Fallback**:
   - Existing `SpoDown.bat` and `npm start` continue functioning cleanly when `DATABASE_URL` / `REDIS_URL` are unset (`local-json` + `local-fs` compatibility mode).
