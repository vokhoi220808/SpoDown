# Current Architecture — SpoDown Studio Pro

## 1. Verified Facts from Repository

### 1.1. High-Level Topology
SpoDown Studio Pro is currently a **single-process Node.js monolithic web server** (`server/index.js`) running Express on `0.0.0.0:3000`, serving static frontend assets from `public/`, maintaining job state in process memory (`Map`), executing `python -m yt_dlp` and `ffmpeg.exe` child processes directly inside the API process, and persisting state in 4 JSON files (`data/*.json`) plus local audio files (`downloads/`).

```text
Browser (public/index.html, styles.css, app.js)
   │  HTTP JSON + SSE (/api/jobs/:id/events) + HTTP Range (/stream)
   ▼
Single Node.js Express Process (server/index.js, 1,004 LOC)
   ├── Inspect / Metadata: sources.js ─▶ spotify.js / youtube.js / lyrics.js
   ├── Job Queue (In-Memory Map + Fixed Concurrency=3 Worker Loop)
   │      └── downloader.js ─▶ spawn('python -m yt_dlp') + audioTools.js (spawn ffmpeg.exe) + node-id3
   ├── Local Persistence: config.js / library.js / collections.js / sync.js ─▶ data/*.json
   └── Local File Storage: downloads/<Playlist>_<jobId>/...
```

### 1.2. Module Dependency Map
- `server/index.js` imports:
  - `./audioTools.js` (`VALID_FORMATS`, `getAudioMimeType`, `probeAudioFile`, `readTrackTags`, `transcodeAudio`, `trimAudioClip`, `updateTrackTags`)
  - `./collections.js` (`addTrackToCustomPlaylist`, `createCustomPlaylist`, `deleteCustomPlaylist`, `getUserCollections`, `removeTrackFromCustomPlaylist`, `toggleFavorite`)
  - `./config.js` (`DEFAULT_DOWNLOADS_DIR`, `VALID_FILE_TEMPLATES`, `VALID_FOLDER_STRUCTURES`, `getConfig`, `getPublicConfig`, `saveConfig`)
  - `./downloader.js` (`downloadTrackToMp3`, `fetchCoverBuffer`, `sanitizeFileName`)
  - `./library.js` (`deleteLibraryEntry`, `deleteLibraryTrack`, `getLibraryEntry`, `listLibraryEntries`, `resolveLibraryTrackPath`, `updateLibraryTrackMeta`, `upsertLibraryEntry`)
  - `./lyrics.js` (`fetchLyrics`)
  - `./security.js` (`AUTO_CLEANUP_HOURS`, `PUBLIC_MODE`, `createRateLimiter`, `getLanUrls`, `hasAdminAccess`, `isLocalClient`, `securityHeaders`)
  - `./sources.js` (`fetchCollection`)
  - `./sync.js` (`addWatchedPlaylist`, `checkWatchedPlaylist`, `findLibraryDuplicates`, `listWatchedPlaylists`, `removeDuplicateTracks`, `removeWatchedPlaylist`)
- `server/sources.js` -> `spotify.js` (reads `config.js`) and `youtube.js` (spawns `python -m yt_dlp`).
- `server/downloader.js` -> `audioTools.js` + `lyrics.js`.
- `server/collections.js` & `server/sync.js` -> `library.js` + `config.js`.

### 1.3. State & Coupling Analysis
- **In-Memory State:** `jobs` (`Map`), `inspectCache` (`Map`, 10-min TTL), `cachedConfig` (in `config.js`), `cachedApiToken` (in `spotify.js`), and `hits` (`Map` inside `createRateLimiter` in `security.js`). Any server restart loses all active/completed `jobs` references, SSE subscriptions, and rate-limiter windows.
- **No User Identity:** Zero user accounts/sessions exist. Multi-tenancy is simulated coarsely via `isLocalClient(req)` vs `PUBLIC_MODE=true` + optional single `ADMIN_TOKEN`. All users in Public Mode share the same `library.json`, `collections.json`, and `downloads/` namespace.
- **Frontend Architecture (`public/app.js`):** Single 2,428-line script in global/module-less scope managing DOM refs (`el`), application `state` object, Dual-Deck `<audio>` Web Audio graph (`AudioContext`, `GainNode`, 5x `BiquadFilterNode`, `AnalyserNode`), SSE `EventSource`, modals, and API `fetch('/api/...')` calls assuming same-origin.

---

## 2. Assumptions Requiring Validation
- Assumed Python `3.15` + `yt-dlp` will be packaged inside the dedicated Railway Worker Docker container (since Railway standard Nixpacks Node images may not keep `yt-dlp-ejs` and `ffmpeg` aligned cleanly without a Dockerfile).
- Assumed Spotify `embed` scraping (`open.spotify.com/embed/...`) remains supplementary/fallback only and should have circuit-breaking/monitoring.

---

## 3. Proposed Target Changes
1. **Modular Monolith Split:** Extract `packages/shared`, `packages/media`, `packages/database`, `packages/storage`, `packages/queue`, `packages/auth` incrementally without breaking local startup.
2. **Process Separation:** Move `runJobQueue`, `yt-dlp`, `ffmpeg`, ZIP generation, and batch conversion out of `apps/api` into `apps/worker` driven by BullMQ on Redis/Valkey.
3. **Frontend Modularization:** Split `public/app.js` into ES modules under `apps/web/src/` with `API_BASE_URL` configuration for Vercel deployment.

---

## 4. Known Risks
- **Blocking & Resource Contention:** Currently, running `/api/library/:entryId/convert` runs FFmpeg sequentially in the Express request lifecycle; for a 50-track FLAC conversion, the HTTP request will time out on Railway/reverse proxies (>60-120s).
- **Concurrent JSON Race Conditions:** Concurrent calls to `upsertLibraryEntry`, `toggleFavorite`, or `updateLibraryTrackMeta` perform read-modify-write on JSON files without file locking (`writeStore`), risking lost updates.

---

## 5. Decisions Requiring User Approval
- Approve splitting into `apps/web` (Vercel), `apps/api` (Railway), and `apps/worker` (Railway) while keeping `legacy/` or root scripts working during migration.
