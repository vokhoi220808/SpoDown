# Data Flow Analysis — SpoDown Studio Pro

## 1. Verified Current Data Flows

### 1.1. Link Inspection Flow
1. User enters/drops URL in `public/app.js` (`inspectUrl`).
2. `POST /api/inspect` passes `inspectLimiter` -> `fetchCollection(url)` (`server/sources.js`).
3. If YouTube URL -> spawns `python -m yt_dlp --flat-playlist --dump-single-json` (`server/youtube.js`).
4. If Spotify URL -> follows `spotify.link` redirects (`fetch`), then calls Spotify Web API (using token from `data/config.json` creds) or scrapes `https://open.spotify.com/embed/{type}/{id}` `__NEXT_DATA__` (`server/spotify.js`).
5. Result cached in process-local `inspectCache` (`Map`, 10-min TTL) and returned to browser.

### 1.2. Media Acquisition & Processing Flow
1. `POST /api/jobs` creates an in-memory `job` object in `jobs` `Map`, creates `downloads/<Playlist>_<jobId>/`, and invokes `runJobQueue(job)` asynchronously without awaiting completion.
2. `runJobQueue` spawns up to `CONCURRENCY=3` worker loops in the same Node.js process:
   - Fetches playlist/track artwork via HTTP (`fetchCoverBuffer`) and caches in job-local `coverCache`.
   - In parallel: searches YouTube via `python -m yt_dlp ytsearch5:...` (unless `sourceUrl` exists) AND fetches lyrics from `lrclib.net` (`server/lyrics.js`).
   - Downloads raw audio stream to `<targetDir>/<baseName>.raw.<index>.<ext>`.
   - Runs `ffmpeg-static` (`transcodeAudio`) to transcode (+ optional `loudnorm`) to `.mp3`/`.m4a`/`.flac`/`.wav`, then deletes raw file in `finally`.
   - If `.mp3`, writes ID3 tags + cover + `USLT` lyrics via `NodeID3.write`.
   - Emits `track` and `job` SSE events to all `job.sseClients`.
3. On completion/cancellation, `upsertLibraryEntry(job)` reads, mutates, and overwrites `data/library.json`.

### 1.3. Persistence & Playback Flows
- **Playback:** `<audio>` elements (`deckA`/`deckB` with `crossOrigin="anonymous"`) request `/api/jobs/:jobId/tracks/:index/stream` or `/api/library/:entryId/tracks/:fileName/stream` (Express `res.sendFile` handles HTTP `206` Range). Audio passes through `AudioContext` -> `GainNode` -> 5x `BiquadFilterNode` -> `AnalyserNode` -> `ctx.destination`.
- **JSON Mutations:** `library.js`, `collections.js`, `sync.js`, and `config.js` read the entire JSON file into memory and `fs.writeFile` the entire array/object back on every change.

---

## 2. Assumptions Requiring Validation
- Assumed SSE clients can tolerate 250–500ms progress throttling in cloud mode to prevent Redis/SSE saturation.
- Assumed R2 presigned GET URLs with `ResponseContentDisposition` and R2 bucket CORS headers allow Web Audio `AnalyserNode` + `Range` seeking across Chrome, Edge, Firefox, and Safari.

---

## 3. Proposed Target Data Flows
1. **API -> DB + Queue:** `POST /api/v2/jobs` validates auth & quota -> writes `download_jobs` + `job_items` in PostgreSQL transaction -> publishes BullMQ jobs -> returns `202 Accepted` with `jobId`.
2. **Worker -> R2 + DB + Redis Pub/Sub:** Railway Worker pulls BullMQ job -> processes media in isolated `/tmp/<jobId>` -> verifies output (`probe`) -> uploads to Cloudflare R2 (`private-media/<userId>/<mediaId>.<ext>`) -> updates PostgreSQL (`media_files`, `job_items`) -> publishes progress to Redis Pub/Sub -> cleans `/tmp/<jobId>`.
3. **API SSE -> Browser:** Any Railway API replica subscribed to Redis channel `job:<jobId>` forwards events with monotonic `seq` and `id` (`Last-Event-ID` replay from Redis stream/cache or PostgreSQL `job_events`).

---

## 4. Known Risks
- **Partial JSON Corruption / Lost Updates:** Concurrent writes to `data/library.json` or `data/collections.json` can overwrite each other.
- **Orphaned Temp Files:** Current `downloads/` already contains 3 `.webm` raw/partial files left from aborted runs, and `library.json` became empty despite 738.83 MB remaining on disk.
- **Cross-Origin Audio Graph Failure:** If R2 CORS is misconfigured on production domain, Web Audio `MediaElementAudioSourceNode` will output silence.

---

## 5. Decisions Requiring User Approval
- Approve transactional outbox vs direct BullMQ enqueue + DB reconciliation sweep for failed Redis publishes.
