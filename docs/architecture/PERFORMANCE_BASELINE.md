# Performance Baseline — SpoDown Studio Pro

**Measurement Date:** 2026-12-03  
**Host Environment:** Windows, Node.js `v26.13.1`, Python `3.15.2`, `localhost:3000` (local single-process server)

---

## 1. Verified Baseline Measurements

### 1.1. Process & Startup Baseline
- **Cold Server Startup Time (`node server/index.js`):** `661.52 ms` / `663.35 ms` (2 runs).
- **Idle Node Process Memory (`WorkingSet64`):** `64.66 MB` (`CPU` accumulated: `1.14 s`).
- **Current Local Storage Footprint (`downloads/`):** `92` files totaling `738.83 MB`.

### 1.2. Measured Endpoint Latencies
*(5 runs each for local routes; 3 runs for Spotify inspect; 2 runs for LRCLIB lyrics)*

| Endpoint | Status | Min | p50 | Max | Avg |
|---|---:|---:|---:|---:|---:|
| `GET /` (Static HTML) | 200 | 2.60 ms | 5.63 ms | 73.42 ms | 18.21 ms |
| `GET /api/health` | 200 | 1.69 ms | 1.81 ms | 3.11 ms | 2.10 ms |
| `GET /api/server-info` | 200 | 6.60 ms | 7.74 ms | 9.42 ms | 7.84 ms |
| `GET /api/config` | 200 | 0.94 ms | 1.27 ms | 1.55 ms | 1.25 ms |
| `GET /api/library` (`[]`) | 200 | 1.13 ms | 1.36 ms | 5.06 ms | 2.02 ms |
| `GET /api/user-collections` | 200 | 1.33 ms | 1.38 ms | 2.14 ms | 1.55 ms |
| `POST /api/inspect` (Spotify Embed, cached/live) | 200 | 476.79 ms | 575.67 ms | 1118.05 ms | 723.51 ms |
| `GET /api/lyrics` (LRCLIB external) | 200 | 280.59 ms | 439.74 ms | 439.74 ms | 360.17 ms |

### 1.3. Observed Browser & Media Processing Characteristics
- **Single-track MP3 job (observed in prior end-to-end test):** ~10–15s end-to-end including YouTube search, download, `ffmpeg` transcode, and ID3 tagging (`~4.38 MB` output).
- **Batch format convert (`POST /api/library/:entryId/convert`):** Executes synchronously in Express request handler; risk of HTTP timeout for playlists >5–10 tracks.
- **Frontend Track Rendering:** `renderVisibleTracks()` and `renderLibrary()` rebuild entire DOM lists (`innerHTML = ''`) on every SSE `track` update and play/pause toggle; this will cause jank for large playlists (>200 tracks) or large libraries (>1,000 tracks).

---

## 2. Target Production SLOs (Proposed)
- API read p95 `< 200 ms` under reference load (50 concurrent users).
- Library search p95 `< 250 ms` for `10,000` tracks (via PostgreSQL GIN/trigram indexes + cursor pagination).
- Job creation (`POST /api/v2/jobs`) p95 `< 500 ms` (async BullMQ enqueue).
- Frontend LCP p75 `< 2.5 s` on Vercel CDN.
- SSE reconnection & state recovery `< 5 s` via `Last-Event-ID`.

---

## 3. Assumptions Requiring Validation
- Cloud latency between Vercel (Edge/CDN), Railway API, Supabase PostgreSQL, Upstash/Railway Redis, and Cloudflare R2 must be benchmarked in Staging (Phase 1 & Phase 4) after region co-location (e.g. `us-east` or `ap-southeast`).

---

## 4. Known Performance Risks
- **Full DOM Re-renders on SSE Ticks:** Currently `es.addEventListener('track', ...)` calls `renderVisibleTracks()` (re-creating all `<li>` nodes on every % update across 3 concurrent downloads). Incremental row patching + SSE throttling (max 2 updates/sec/track) is required.
- **Synchronous `probeAudioFile` / `trim` / `convert` on API:** Must move to `apps/worker`.
