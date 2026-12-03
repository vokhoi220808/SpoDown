<div align="center">

<img src="public/logo.svg" alt="SpoDown Studio Pro Logo" width="116" height="116" />

# SpoDown Studio Pro 2.0

**Production-Ready Multi-User Music Management, Source Analysis & Audio Processing Platform**

[![Ngôn ngữ: Tiếng Việt](https://img.shields.io/badge/Ng%C3%B4n%20ng%E1%BB%AF-Ti%E1%BA%BFng%20Vi%E1%BB%87t%20(Primary)-1DB954?style=for-the-badge&logo=googletranslate&logoColor=white)](README.md)
[![Language: English](https://img.shields.io/badge/Language-English%20(Secondary)-2563EB?style=for-the-badge&logo=readthedocs&logoColor=white)](README.en.md)

![Node.js](https://img.shields.io/badge/Node.js-22%2B%20ESM-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Frontend](https://img.shields.io/badge/Frontend-Vite%20%2B%20Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Backend](https://img.shields.io/badge/API%20%26%20Workers-Express%20%2B%20Railway-0B0D0E?style=flat-square&logo=railway&logoColor=white)
![Database](https://img.shields.io/badge/Database%20%26%20Auth-Supabase%20PostgreSQL-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![Queue](https://img.shields.io/badge/Queue-BullMQ%20%2B%20Redis-DC382D?style=flat-square&logo=redis&logoColor=white)
![Storage](https://img.shields.io/badge/Storage-Cloudflare%20R2-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-22%2F22%20Passing-16A34A?style=flat-square&logo=checkmarx&logoColor=white)

<p>
  <a href="#-key-features">Features</a> •
  <a href="#-system-architecture">Cloud Architecture</a> •
  <a href="#-repository-structure">Project Structure</a> •
  <a href="#-local-quick-start">Local Quick Start</a> •
  <a href="#-cloud-production-deployment">Cloud Deployment</a> •
  <a href="#-testing--security">Testing & Security</a> •
  <a href="README.md">Bản Tiếng Việt (Chính)</a>
</p>

</div>

---

## 🌐 Language Versions / Phiên bản ngôn ngữ

- 🇻🇳 **Vietnamese (Primary README):** [`README.md`](README.md)
- 🇬🇧 **English (Secondary documentation):** [`README.en.md`](README.en.md) *(you are viewing this file)*

---

## 📖 Overview

**SpoDown Studio Pro 2.0** is a full-stack music source analyzer (**Spotify**, **YouTube**, **YouTube Music**), audio converter (**MP3 / M4A / FLAC / WAV**), metadata/ID3 & lyrics processor, and interactive **Music Studio** player—upgraded into a multi-user cloud architecture while preserving 100% of its local desktop capabilities.

The platform runs seamlessly in **two modes** from the same monorepo:
1. **Local Desktop Mode (Windows 1-Click / LAN):** Launch directly via `SpoDown.bat` or `npm start` without external databases or queues required.
2. **Production Cloud Mode:** Separated **Vercel** static frontend (`apps/web`), **Railway** REST/SSE API (`apps/api`), isolated **Railway** media workers (`apps/worker`), **Supabase PostgreSQL + RLS + Auth**, **Redis/Valkey + BullMQ**, **Cloudflare R2** private storage, and **GitHub Actions CI/CD**.

---

## ✨ Key Features

<details open>
<summary><strong>1. Source Analysis & Audio Processing Pipeline</strong></summary>

- **Multi-source metadata inspection:** Supports **Spotify** (playlists, albums, tracks, `spotify.link` short URLs, Spotify URIs) with Spotify Web API pagination, plus **YouTube** and **YouTube Music**.
- **Confidence-scored matching & quality truthfulness:** Scores candidate matches on title, artist, duration drift, and variant modifiers (`live`, `remix`, `cover`, `sped up`), and flags lossy-to-FLAC/WAV upconversions transparently (`classifyAudioProvenance`).
- **Multi-format transcoding:** Outputs **MP3** (`128–320 kbps`), **M4A (AAC)**, **FLAC**, and **WAV** via FFmpeg with optional **EBU R128 (`-14 LUFS`)** loudness normalization.
- **Metadata & packaging:** Customizable filename templates (`{index} - {artist} - {title}`), folder organization (`flat`, `artist`, `album`, `artist-album`), ID3v2 + artwork + lyrics embedding, and non-blocking streaming **ZIP** exports via `yazl`.
- **Strict output verification:** Validates file existence, non-zero byte size, FFmpeg audio stream/codec match, and duration before marking any job complete.

</details>

<details>
<summary><strong>2. Music Studio & Playback Experience</strong></summary>

- Full audio playback across personal library tracks plus **30s Spotify Preview** playback when available.
- **Web Audio API Studio:** **5-band Equalizer**, track **Crossfade**, playback speed & pitch controls, and **Sleep Timer**.
- **Visuals & Lyrics:** Real-time **Canvas Audio Visualizer**, synchronized **Karaoke lyrics**, Fullscreen player, keyboard shortcuts, and **MediaSession API** integration.

</details>

<details>
<summary><strong>3. Library Management & Audio Tools</strong></summary>

- Download history, **Favorites**, **Personal Playlists**, instant search/filtering, and **Duplicate Track Detection**.
- Direct **ID3 Tag & Cover Artwork** editor, **Audio Clip Trimmer** with fade-in/fade-out, and technical stream inspection (`codec`, `bitrate`, `sampleRateHz`, `channels`).
- Batch format conversion, **Watched Playlist Sync**, exports (**M3U8 / CSV / JSON / ZIP**), and **QR Code** sharing.

</details>

<details>
<summary><strong>4. Multi-User Security, Reliability & Operations</strong></summary>

- **Auth & Data Isolation:** **Supabase Auth** JWT/JWKS verification, role-based access control (`user`, `admin`), and **PostgreSQL Row-Level Security (RLS)**.
- **Private R2 Object Storage:** Media stored under UUID keys (`private-media/<userId>/<mediaId>.<ext>`) with ownership checks, audit logging (`audit_logs`), and short-lived presigned URLs.
- **Hardened Input & SSRF Guards:** Blocks private/loopback/link-local/metadata IPs, DNS rebinding redirects, path traversal (`..`), shell injection, DRM/CAPTCHA bypass attempts, and enforces daily user job quotas (`429`).
- **Resilient Realtime & Workers:** **SSE** streams with `Last-Event-ID` replay backed by PostgreSQL `job_events` and Redis Pub/Sub, paired with a **Transactional Outbox Reconciler** and graceful `SIGTERM` drain.
- **Observability & Recovery:** Secret-redacting structured JSON logs, **Prometheus** metrics (`/api/v2/admin/metrics`), SLO alerts, and **SHA-256** checksummed database backup/restore CLI.

</details>

---

## 🏗 System Architecture

```mermaid
flowchart LR
    User["Browser / PWA"] -->|HTTPS| Web["apps/web\n(Vite Frontend on Vercel)"]
    Web -->|REST API + SSE\nBearer JWT| API["apps/api\n(Express API v2 on Railway)"]
    API -->|RLS + SQL| DB[("Supabase PostgreSQL\n& Auth")]
    API -->|Enqueue + Pub/Sub| Redis[("Redis / Valkey\nBullMQ")]
    API -->|Presigned URL| R2[("Cloudflare R2\nPrivate Buckets")]
    Redis -->|Consume 7 Queues| Worker["apps/worker\n(Isolated Media Worker\nFFmpeg + yt-dlp + yazl)"]
    Worker -->|Update State & Events| DB
    Worker -->|Upload Verified Media & ZIP| R2
```

### Dedicated BullMQ Queues

| Queue | Responsibility | Default Concurrency |
|---|---|---|
| `source-analysis` | Spotify / YouTube / YouTube Music metadata resolution | 6 |
| `media-acquisition` | Authorized audio acquisition & job lifecycle orchestration | 3 |
| `audio-processing` | FFmpeg transcoding, `-14 LUFS` normalization, clip trimming | 2 |
| `metadata-processing` | Lyrics retrieval & ID3/artwork tagging | 4 |
| `exports` | Streaming **ZIP** creation (`yazl`) & R2 `exports/` upload | 2 |
| `playlist-sync` | Watched playlist delta synchronization | 3 |
| `cleanup` | Temporary sandbox `/tmp` cleanup & expired R2 object purge | 2 |

---

## 📂 Repository Structure

```text
spo-dowlod/
├── apps/
│   ├── web/                 # Vite + Native ES Modules frontend (Vercel target)
│   ├── api/                 # Express v2 REST/SSE API, Health & Admin endpoints (Railway target)
│   └── worker/              # Isolated BullMQ Worker service + /health probe (Railway target)
├── packages/
│   ├── shared/              # SSRF/IP validator, input guards, JOB_STATES, AppError hierarchy
│   ├── database/            # PostgreSQL pool, migrations 001 & 002 (RLS), repositories
│   ├── auth/                # Supabase JWT/JWKS verifier & RBAC middleware
│   ├── queue/               # BullMQ registry, 13-state machine, SSE broker, Outbox reconciler
│   ├── storage/             # Cloudflare R2 S3 client, UUID keys, presign lifecycle & memory driver
│   ├── media/               # Provenance classifier, match scorer, DRM/bot policy, FFmpeg verifier, yazl ZIP
│   └── observability/       # Secret-redacting JSON logger, latency histograms & Prometheus exporter
├── server/                  # Local-mode compatible core server & media adapters
├── public/                  # Legacy static frontend & SVG branding (logo.svg)
├── scripts/
│   ├── run-migrations.js    # Advisory-locked SQL migration CLI
│   ├── migrate-json-to-pg.js# Legacy JSON -> PostgreSQL migration tool with backup & quarantine
│   └── backup-restore-db.js # SHA-256 verified logical PostgreSQL snapshot export/restore CLI
├── infra/
│   ├── docker/              # api.Dockerfile & worker.Dockerfile
│   ├── railway/             # api.railway.toml & worker.railway.toml
│   └── vercel/              # vercel.json
├── .github/workflows/       # ci.yml, deploy-staging.yml, deploy-production.yml
├── docs/
│   ├── architecture/        # 10 architecture, audit, threat model & acceptance documents
│   ├── deployment/          # STAGING_PRODUCTION_SETUP.md & ROLLBACK_PLAN.md
│   └── operations/          # RUNBOOKS.md & BACKUP_RESTORE.md
├── tests/                   # unit/, integration/, security/, performance/, e2e/
├── SpoDown.bat              # Windows 1-click local launcher
└── SpoDown-Public.bat       # Windows public/LAN hardened launcher
```

---

## 🚀 Local Quick Start

### Prerequisites

- **Node.js `>= 22`** (npm workspaces)
- **Python 3** + `yt-dlp` & `yt-dlp-ejs` (required for YouTube/YouTube Music acquisition):
  ```bash
  python -m pip install yt-dlp yt-dlp-ejs
  ```
- **FFmpeg** (bundled via `ffmpeg-static` locally; installed system-wide in container images)

### Option 1: Windows 1-Click

- **Personal Local Studio:** Double-click [`SpoDown.bat`](SpoDown.bat) → opens `http://localhost:3000`.
- **Public / LAN Host:** Double-click [`SpoDown-Public.bat`](SpoDown-Public.bat) (enables `PUBLIC_MODE=true`, IP rate limits, OS-route lockouts, and auto-cleanup).

### Option 2: CLI / Developer Workflow

```bash
# 1. Install all workspace dependencies
npm install

# 2. Optional: configure cloud environment variables
cp .env.example .env

# 3. Start API + Web at http://localhost:3000
npm start

# Build Vercel Vite frontend bundle separately
npm run build:web
```

---

## ☁️ Cloud Production Deployment

Full instructions for isolating **Staging** and **Production** across Vercel, Railway, Supabase, Redis, and Cloudflare R2 (including Web Audio API CORS + HTTP `Range` rules) are documented in:

- 📘 **Setup Guide:** [`docs/deployment/STAGING_PRODUCTION_SETUP.md`](docs/deployment/STAGING_PRODUCTION_SETUP.md)
- 🔄 **Rollback Plan:** [`docs/deployment/ROLLBACK_PLAN.md`](docs/deployment/ROLLBACK_PLAN.md)
- 🛠 **Operations Runbooks:** [`docs/operations/RUNBOOKS.md`](docs/operations/RUNBOOKS.md)
- 💾 **Backup & Restore:** [`docs/operations/BACKUP_RESTORE.md`](docs/operations/BACKUP_RESTORE.md)

### Useful Scripts

| Command | Purpose |
|---|---|
| `npm start` | Start unified local/cloud API & UI server (`PORT=3000`) |
| `npm run start:api` | Start API service entrypoint (`apps/api/src/index.js`) |
| `npm run start:worker` | Start isolated BullMQ worker service (`apps/worker/src/index.js`) |
| `npm run dev:web` / `npm run build:web` | Develop / build Vite frontend (`apps/web/dist`) |
| `npm run db:migrate` | Run versioned PostgreSQL migrations (`001` & `002` RLS) |
| `npm run db:backup` / `npm run db:restore` | Export / restore SHA-256 verified logical DB snapshots |
| `npm test` | Run Unit, Integration, Security, Load Benchmark & E2E tests |
| `npm run test:load` | Run concurrent load benchmark (10 / 50 / 100 users) |
| `npm run lint:syntax` | Syntax-check all core entrypoints and CLI scripts |

---

## 🧪 Testing & Security

```bash
npm run lint:syntax && npm run build:web && npm test
```

Current local verification stands at **22/22 tests passing** (using `pg-mem` simulated PostgreSQL and in-memory R2 driver alongside real `ffmpeg-static` execution):

| Suite | Coverage | Location |
|---|---|---|
| **Unit** | SSRF IP/URL guards, filename sanitization, CORS allowlist, prod error masking, health probes | [`tests/unit/`](tests/unit/) |
| **Integration** | SQL migrations, legacy JSON migration, 13-state machine, outbox recovery, real FFmpeg worker + SSE `Last-Event-ID` + ZIP + Trim | [`tests/integration/`](tests/integration/) |
| **Security** | JWT/RBAC/BOLA isolation, cross-user R2 presign denial, SSRF matrix, quota `429`, log redaction, SHA-256 backup tamper checks | [`tests/security/`](tests/security/) |
| **Performance** | Concurrent load across **10 / 50 / 100 concurrent users** (100% HTTP 200, zero 5xx errors, zero SLO alerts) | [`tests/performance/load-benchmark.test.js`](tests/performance/load-benchmark.test.js) |
| **E2E Smoke** | Full journey: Vite build → API → Auth → Queue → FFmpeg Worker → R2 → SSE → Playlist → ZIP → Soft Delete | [`tests/e2e/cloud-smoke.test.js`](tests/e2e/cloud-smoke.test.js) |

---

<div align="center">

Built by **SpoDown Engineering** · [Tiếng Việt (Chính)](README.md) · [Architecture Docs](docs/architecture/)

</div>
