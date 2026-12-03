# SpoDown Studio Pro — Staging & Production Deployment Guide

## 1. Environment Isolation Matrix

Staging and Production **must never share** databases, Redis instances, R2 buckets, Supabase projects, or signing keys.

| Component | Staging | Production |
|---|---|---|
| **Vercel Frontend** | Preview / `staging` branch (`VITE_APP_ENV=staging`) | `master` / release tag (`VITE_APP_ENV=production`) |
| **Railway API** | `spodown-api-staging` (`infra/docker/api.Dockerfile`) | `spodown-api-prod` (`infra/docker/api.Dockerfile`) |
| **Railway Worker** | `spodown-worker-staging` (`infra/docker/worker.Dockerfile`) | `spodown-worker-prod` (`infra/docker/worker.railway.toml`) |
| **Supabase Project** | Dedicated staging DB + Auth (`SUPABASE_URL` staging) | Dedicated prod DB + Auth (`SUPABASE_URL` prod) |
| **Redis / Valkey** | Dedicated staging Redis (`REDIS_URL` staging) | Dedicated prod Redis (`REDIS_URL` prod) |
| **Cloudflare R2** | `spodown-media-staging` | `spodown-media-prod` |

## 2. Cloudflare R2 Bucket CORS Policy (Required for Web Audio & Seeking)

Configure CORS on both `spodown-media-staging` and `spodown-media-prod` to permit browser playback (`<audio>`, Web Audio `AnalyserNode`, and `Range` seeks) only from your Vercel domains:

```json
[
  {
    "AllowedOrigins": [
      "https://spodown.vercel.app",
      "https://spodown-staging.vercel.app"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range", "Content-Type"],
    "ExposeHeaders": ["Accept-Ranges", "Content-Length", "Content-Range", "ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

And attach an R2 Lifecycle Rule expiring `temporary-jobs/*` and `exports/*` after **1 day** (`24h`), matching worker cleanup.

## 3. Initial Provisioning Checklist

1. **Supabase**:
   - Create separate staging and production projects.
   - Copy `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
   - Run `DATABASE_URL=... npm run db:migrate`.
2. **Railway**:
   - Create two services per environment (`api` using `infra/railway/api.railway.toml`, `worker` using `infra/railway/worker.railway.toml`).
   - Set environment variables from `.env.example`. Ensure `PUBLIC_MODE=true`, `LOCAL_DESKTOP_MODE=false`, and `CORS_ORIGIN` includes only your exact Vercel origin(s).
3. **Vercel**:
   - Connect repo with root `apps/web` or root config (`infra/vercel/vercel.json`).
   - Set only public build vars: `VITE_API_BASE_URL`, `VITE_APP_ENV`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. **Never** expose `SUPABASE_SERVICE_ROLE_KEY` or `R2_*` keys to Vercel.
4. **GitHub Actions Secrets**:
   - Configure `STAGING_DATABASE_URL`, `PROD_DATABASE_URL`, `RAILWAY_TOKEN`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` inside GitHub Environment secrets (`staging` & `production` with required reviewer approval on `production`).
