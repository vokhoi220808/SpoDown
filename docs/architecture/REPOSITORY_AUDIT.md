# Repository Audit — SpoDown Studio Pro

**Audit Date:** 2026-12-03  
**Workspace:** `d:\Code\web\music\spo-dowlod`  
**Phase:** PHASE 0 — Audit & Design (No application source files modified)

---

## 1. Verified Facts from Repository

### 1.1. Runtime & Tooling Environment
- **Node.js:** `v26.13.1` (`"type": "module"` ESM project in `package.json`).
- **npm:** `11.20.0` (invoked via `npm.cmd` on Windows PowerShell due to execution policy on `npm.ps1`).
- **Python:** `3.15.2` with `yt-dlp==2026.11.23` and `yt-dlp-ejs==0.8.0` installed globally in site-packages.
- **FFmpeg:** Bundled via `ffmpeg-static@5.3.0` (`node_modules/ffmpeg-static/ffmpeg.exe`). Note: `ffprobe.exe` is NOT included in `ffmpeg-static`; technical probing parses `ffmpeg -hide_banner -i` stderr.
- **Version Control:** `.git` directory does **not** exist (`fatal: not a git repository`). No git history or commit checkpoints exist yet.

### 1.2. Repository File Inventory
| Path | Type | Size (Bytes) | Lines | Verified Role |
|---|---|---:|---:|---|
| `package.json` | Manifest | 382 | 17 | Project metadata (`spo-dowlod`), 5 dependencies, `start` script only (no `test`/`lint` scripts) |
| `package-lock.json` | Lockfile | 86,102 | 2,357 | Lockfile v3 pinning 174+ transitive packages |
| `README.md` | Docs | 1,634 | 22 | Local and `PUBLIC_MODE` setup guide |
| `.gitignore` | Config | 36 | 4 | Ignores `node_modules/`, `downloads/`, `data/`, `.env` |
| `SpoDown.bat` | Launcher | 107 | 6 | Windows 1-click local launcher (`http://localhost:3000`) |
| `SpoDown-Public.bat` | Launcher | 240 | 8 | Windows launcher with `PUBLIC_MODE=true`, `AUTO_CLEANUP_HOURS=12` |
| `server/index.js` | Backend | 36,621 | 1,004 | Monolithic Express server, 43 HTTP routes, in-memory `jobs` map, worker queue, SSE broadcaster |
| `server/sources.js` | Backend | 499 | 15 | Router dispatching URLs to Spotify or YouTube parsers |
| `server/spotify.js` | Backend | 11,205 | 331 | Spotify URL resolver, Client Credentials OAuth + pagination, public embed `__NEXT_DATA__` scraper |
| `server/youtube.js` | Backend | 4,870 | 150 | YouTube / YouTube Music playlist & track extractor via `yt-dlp --flat-playlist --dump-single-json` |
| `server/downloader.js` | Backend | 9,796 | 315 | Track search/acquisition (`yt-dlp`), transcode orchestration, ID3v2/cover/lyrics embedding |
| `server/audioTools.js` | Backend | 7,016 | 209 | FFmpeg transcoding (`mp3`/`m4a`/`flac`/`wav`), `-14 LUFS` `loudnorm`, `node-id3` read/write, trimming, probing |
| `server/lyrics.js` | Backend | 2,338 | 69 | LRCLIB public API client (`/api/get` + `/api/search`) |
| `server/library.js` | Backend | 5,922 | 173 | `data/library.json` persistence, disk pruning, safe path resolution |
| `server/collections.js` | Backend | 3,949 | 111 | `data/collections.json` persistence for Favorites & Custom Playlists |
| `server/sync.js` | Backend | 5,053 | 153 | `data/watched.json` persistence, track diffing, normalized duplicate detection |
| `server/config.js` | Backend | 3,355 | 98 | `data/config.json` persistence (`spotifyClientId`, `spotifyClientSecret`, defaults) |
| `server/security.js` | Backend | 2,949 | 90 | Loopback/admin checks, sliding-window IP rate limiter, security headers, LAN IP discovery |
| `public/index.html` | Frontend | 38,774 | 730 | Single-page HTML shell with tabs, modals, dual `<audio>` decks, fullscreen Now Playing |
| `public/styles.css` | Frontend | 34,058 | 1,773 | Dark studio CSS, 4 themes, responsive grids, custom sleek range sliders |
| `public/app.js` | Frontend | 99,554 | 2,428 | Monolithic Vanilla JS frontend state, SSE client, Dual-Deck Web Audio EQ/Crossfade/Visualizer |
| `public/logo.svg` | Asset | 1,861 | 30 | Vector favicon and header brand mark |

### 1.3. Discovered Runtime Data & Technical Debt
- **`data/config.json` (248 bytes):** Contains **live Spotify `spotifyClientId` and `spotifyClientSecret` in plaintext** on disk (file is gitignored, not committed, but unencrypted on disk).
- **`data/library.json` (`[]`) vs `downloads/` (92 files, 738.83 MB):** Critical desynchronization observed! Four playlist folders exist on disk (`Foreign music_2254bdc3f889`, `Foreign music_aeb0feda1ab1`, `My playlist_87f632aa405c`, `My playlist_af6cf8279c37`) containing ~89 MP3s plus 3 orphaned `.webm` partial files (`07 - Coldplay...webm`, `08 - Martin Garrix...webm`, `32 - 14 Casper...webm`), while `library.json` is `[]` (empty) because interrupted jobs or pre-library runs were not persisted and `library.json` was overwritten.
- **`data/collections.json` (96 bytes):** Contains an orphaned favorite reference (`"1fb7c0114b57::01 - Jamie Miller - Babydoll.mp3"`) whose `entryId` no longer exists in `library.json`.
- **Dependency Audit (`npm audit`):** `5 moderate severity vulnerabilities` via `archiver@7.0.1` -> `archiver-utils` -> `glob@10.x` & `minimatch`. Upgrading requires breaking `archiver@8.0.0` or replacing ZIP streaming.
- **Automated Tests:** No persistent `tests/` suite or `npm test` script exists in the repository; previous validations were ad-hoc CLI scripts.

---

## 2. Assumptions Requiring Validation
1. Whether the existing 92 files (~738.83 MB) in `downloads/` should be imported/reconciled into the new PostgreSQL + R2 schema during Phase 2/3, or treated as local legacy archives.
2. Whether the live `spotifyClientId` / `spotifyClientSecret` found in `data/config.json` should be rotated and moved strictly into server environment variables (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`).
3. Legal/licensing policy for **Section 9.4 (Authorized Media Sources)** when deployed publicly on Vercel + Railway (which audio sources are permitted in production vs metadata-only mode).

---

## 3. Proposed Changes (Target Summary)
- Initialize Git repository and baseline tag before Phase 1 changes.
- Separate frontend (`apps/web` -> Vercel) from backend API (`apps/api` -> Railway) and media workers (`apps/worker` -> Railway).
- Replace JSON persistence (`data/*.json`) with Supabase PostgreSQL + Supabase Auth + RLS, migrating/reconciling valid existing data.
- Replace in-memory `jobs` map + `EventEmitter`/SSE `Set` with BullMQ + Redis/Valkey + Redis Pub/Sub SSE broker.
- Replace local `downloads/` disk storage with Cloudflare R2 private buckets + presigned URLs.

---

## 4. Known Risks
- **R-01:** Legal/ToS compliance if public users trigger unauthenticated YouTube downloading (`yt-dlp`) from Railway IPs (IP blocking, bot checks, copyright takedowns).
- **R-02:** `server/index.js` (1,004 lines) and `public/app.js` (2,428 lines) are tightly coupled monoliths; refactoring without an automated regression suite risks regressions.
- **R-03:** `ffmpeg-static` + `yt-dlp` on Railway containers require explicit containerization (Node + Python + FFmpeg) and strict memory/disk caps.

---

## 5. Decisions Requiring User Approval
1. Confirm Git initialization (`git init`) and initial checkpoint commit before Phase 1.
2. Confirm media acquisition policy in production (Section 9.4): keep `yt-dlp` only for authorized/user-permitted sources or configurable provider adapter, and confirm whether existing `downloads/` files should be migrated to R2 or left local.
3. Confirm whether to retain modular Vanilla JS (ES modules + Vite) on Vercel (`apps/web`) per Section 4.1.
