# API Inventory — SpoDown Studio Pro

**Source Verified:** `server/index.js` (43 route handlers + 3 global middlewares, lines 80–1089)

---

## 1. Verified Facts: Complete Endpoint Inventory

### 1.1. Global Middleware (`server/index.js:80-82`)
- `securityHeaders` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`)
- `express.json({ limit: '8mb' })` (large limit exists solely for base64 cover image uploads in ID3 Tag Editor)
- `express.static(PUBLIC_DIR)`

### 1.2. Health, Diagnostics & Configuration
| Method | Path | Auth/Guard | Rate Limit | Request Input | Response |
|---|---|---|---|---|---|
| `GET` | `/api/health` | Public | None | — | `{ ok, uptimeSec, publicMode, activeJobs }` |
| `GET` | `/api/server-info` | Public | None | — | `{ publicMode, isLocalClient, isAdmin, port, lanUrls }` |
| `GET` | `/api/qr` | Public | None | `?text=...` | `200 image/svg+xml` QR code |
| `GET` | `/api/config` | Public (masked if non-admin) | None | — | Public or admin config object |
| `POST` | `/api/config` | `requireAdmin` | None | `{ spotifyClientId, spotifyClientSecret, defaultOutputDir, fileTemplate, folderStructure, embedLyrics, audioFormat, normalizeAudio }` | Updated public config |

### 1.3. Source Analysis & Download Jobs
| Method | Path | Auth/Guard | Rate Limit | Request Input | Response |
|---|---|---|---|---|---|
| `POST` | `/api/inspect` | Public | `inspectLimiter` (30/min/IP) | `{ url }` | Collection metadata + `tracks[]` |
| `POST` | `/api/jobs` | Public (`customDir` gated by `hasAdminAccess`) | `jobLimiter` (12/5min/IP) | `{ url, selectedIndexes, bitrate, audioFormat, normalizeAudio, customDir, fileTemplate, folderStructure, embedLyrics }` | `{ jobId, job }` |
| `GET` | `/api/jobs/:jobId` | Public | None | — | Serialized job snapshot |
| `GET` | `/api/jobs/:jobId/events` | Public | None | — | `text/event-stream` (`job` & `track` events + `: ping` every 15s) |
| `POST` | `/api/jobs/:jobId/cancel` | Public | None | — | `{ ok: true }` (aborts `AbortController`) |
| `POST` | `/api/jobs/:jobId/retry` | Public | None | — | `{ ok: true, job }` |
| `GET` | `/api/jobs/:jobId/tracks/:index/download` | Public | None | — | `res.download` attachment |
| `GET` | `/api/jobs/:jobId/tracks/:index/stream` | Public | None | `Range` header supported via `res.sendFile` | Audio stream |
| `GET` | `/api/jobs/:jobId/download-zip` | Public | None | — | Streaming `application/zip` (level 0) |

### 1.4. Library, Pro Audio Tools & Exports
| Method | Path | Auth/Guard | Rate Limit | Request Input | Response |
|---|---|---|---|---|---|
| `GET` | `/api/library` | Public (`outputDir` hidden if non-admin) | None | — | `{ entries }` |
| `GET` | `/api/library/duplicates` | Public | None | — | `{ groupCount, extraCount, reclaimableBytes, groups }` |
| `POST` | `/api/library/deduplicate` | `requireAdmin` | None | `{ items: [{ entryId, fileName }] }` | `{ deleted }` |
| `GET` | `/api/library/:entryId/export` | Public | None | `?format=m3u8|csv|json` | Playlist export file |
| `POST` | `/api/library/:entryId/convert` | Public (CPU heavy!) | None | `{ format, bitrate, normalizeAudio }` | Synchronous streaming `.zip` after converting all tracks |
| `GET` | `/api/library/:entryId/download-zip` | Public | None | — | Streaming `application/zip` |
| `GET` | `/api/library/:entryId/tracks/:fileName/download` | Public | None | — | `res.download` attachment |
| `GET` | `/api/library/:entryId/tracks/:fileName/stream` | Public | None | `Range` header via `res.sendFile` | Audio stream |
| `GET` | `/api/library/:entryId/tracks/:fileName/probe` | Public | None | — | `{ fileName, format, sizeBytes, duration, bitrateKbps, codec, sampleRateHz, channels }` |
| `GET` | `/api/library/:entryId/tracks/:fileName/tags` | Public | None | — | `{ editable, title, artist, album, lyrics, coverDataUrl }` |
| `PUT` | `/api/library/:entryId/tracks/:fileName/tags` | `requireAdmin` | None | `{ title, artist, album, lyrics, coverDataUrl }` | `{ ok: true, tags }` |
| `POST` | `/api/library/:entryId/tracks/:fileName/trim` | Public (CPU heavy!) | None | `{ startSec, endSec, fadeIn, fadeOut }` | `audio/mpeg` buffer attachment |
| `DELETE` | `/api/library/:entryId` | `requireAdmin` | None | — | `{ ok: true }` |
| `DELETE` | `/api/library/:entryId/tracks/:fileName` | `requireAdmin` | None | — | `{ ok: true }` |

### 1.5. Watched Playlist Sync, Favorites, Custom Playlists, Lyrics & OS Helpers
| Method | Path | Auth/Guard | Rate Limit | Request Input | Response |
|---|---|---|---|---|---|
| `GET` | `/api/watched` | Public | None | — | `{ watched }` |
| `POST` | `/api/watched` | `requireAdmin` | None | `{ url, bitrate, audioFormat, normalizeAudio }` | `{ watched }` |
| `DELETE` | `/api/watched/:watchId` | `requireAdmin` | None | — | `{ ok: true }` |
| `POST` | `/api/watched/:watchId/sync` | `requireAdmin` | None | — | `{ newCount, jobId, job?, watched }` |
| `GET` | `/api/user-collections` | Public | None | — | `{ favorites, playlists }` |
| `POST` | `/api/favorites/toggle` | Public | None | `{ entryId, fileName }` | `{ isFavorite, favorites }` |
| `POST` | `/api/playlists` | Public | None | `{ name }` | `{ playlist }` |
| `DELETE` | `/api/playlists/:id` | Public | None | — | `{ ok: true }` |
| `POST` | `/api/playlists/:id/tracks` | Public | None | `{ entryId, fileName }` | `{ playlist }` |
| `DELETE` | `/api/playlists/:id/tracks` | Public | None | `{ entryId, fileName }` | `{ ok: true }` |
| `GET` | `/api/playlists/:id/export` | Public | None | `?format=m3u8|csv|json` | Export file |
| `GET` | `/api/playlists/:id/download-zip` | Public | None | — | Streaming `application/zip` |
| `GET` | `/api/lyrics` | Public | None | `?title=&artist=&durationMs=` | `{ found, plainLyrics, syncedLyrics }` |
| `POST` | `/api/open-folder` | `requireAdmin` | None | `{ folderPath }` | Spawns OS Explorer/Finder (`{ ok: true }`) |
| `POST` | `/api/pick-folder` | `requireAdmin` | None | — | Spawns PowerShell `FolderBrowserDialog` |

---

## 2. Assumptions Requiring Validation
- Legacy `/api/*` endpoints will remain backward-compatible during Phase 1–3 while `/api/v2/*` is introduced with JWT auth, standard response envelopes, and `requestId`.

---

## 3. Proposed Changes
- Introduce `/api/v2/` routes with `zod` request validation, standard `{ data, meta, requestId }` / `{ error: { code, message, requestId } }` responses, and `requireAuth` middleware.
- Convert synchronous heavy endpoints (`POST /api/library/:entryId/convert`, `POST /api/library/:entryId/tracks/:fileName/trim`, ZIP exports) into async BullMQ worker jobs returning `{ jobId }` + R2 presigned download URLs.
- Deprecate OS-bound endpoints (`/api/open-folder`, `/api/pick-folder`) in cloud mode (retain only behind `LOCAL_DESKTOP_BRIDGE=true` or remove in cloud build).

---

## 4. Known Risks
- **Unauthenticated Mutating Endpoints in Public Mode:** Currently `/api/jobs/:jobId/cancel`, `/api/favorites/toggle`, `/api/playlists*`, `/api/library/:entryId/convert`, and `/api/library/:entryId/tracks/:fileName/trim` lack ownership/auth checks and rate limiting.
- **Unbounded Memory/Disk on `/trim` and `/convert`:** `trimAudioClip` buffers the full clip in RAM; `/convert` converts synchronously in the API process.

---

## 5. Decisions Requiring User Approval
- Approve deprecation timeline for unversioned `/api/*` endpoints once `/api/v2/*` and the new frontend are verified.
