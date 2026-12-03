# Security Threat Model — SpoDown Studio Pro

## 1. Verified Baseline Security Findings
- **Strengths already present:**
  - `server/security.js` enforces `PUBLIC_MODE` / `isLocalClient` / `hasAdminAccess` checks, sliding-window IP rate limiters (`inspectLimiter`, `jobLimiter`), and `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` headers.
  - `server/library.js` uses `path.basename` + `resolveInside` canonical prefix checks against path traversal.
  - Child processes (`yt_dlp`, `ffmpeg`, `powershell.exe`) use `spawn(cmd, argsArray)` rather than shell string concatenation (`exec`).
- **Verified Gaps & Vulnerabilities:**
  1. **No User Authentication or Object Ownership (BOLA/IDOR):** Any user in Public Mode can view `GET /api/library`, `GET /api/jobs/:jobId`, `GET /api/user-collections`, cancel anyone's job (`POST /api/jobs/:jobId/cancel`), toggle global favorites, create/delete custom playlists, or download anyone else's files.
  2. **Plaintext Third-Party Secrets on Disk:** `data/config.json` currently stores live `spotifyClientId` and `spotifyClientSecret` in plaintext.
  3. **SSRF Risk in URL Inspection:** `parseSpotifyUrl` (`server/spotify.js`) calls `fetch(candidate, { redirect: 'follow' })` on `spotify.link` URLs without validating redirect target IPs (no private/loopback/metadata IP blocking). `youtube.js` passes arbitrary `youtube.com`/`youtu.be` URLs directly to `yt-dlp`.
  4. **Unthrottled CPU/Memory DoS Endpoints:** `POST /api/library/:entryId/convert`, `POST /api/library/:entryId/tracks/:fileName/trim`, `GET /api/library/:entryId/download-zip`, and `GET /api/qr` have **no rate limit**, **no concurrency limit**, and **no auth** in Public Mode.
  5. **In-Memory Rate Limiter:** Resets on restart and cannot coordinate across multiple replicas.
  6. **Missing CSP & Strict CORS:** No Content-Security-Policy header; cross-origin Vercel -> Railway API requires strict CORS allowlist (currently absent).
  7. **Dependency Vulnerabilities (`npm audit`):** 5 moderate vulnerabilities in transitive `glob` (`GHSA-3g3m-2fjr-6pw4`) and `minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`) under `archiver@7.0.1`.
  8. **Excessive JSON Body Limit:** `express.json({ limit: '8mb' })` applied globally to all endpoints.

---

## 2. Threat-to-Control Matrix (Target Production)

| Threat | Attack Vector | Target Control | Verification Test |
|---|---|---|---|
| Auth Bypass / Missing Auth | Unauthenticated call to `/api/v2/library`, `/jobs`, `/playlists` | Supabase Auth JWT verification (`iss`, `aud`, `exp`, signature) on every private route; deny-by-default | Security test: unauthenticated & expired JWT -> `401` |
| BOLA / IDOR | User A requests `/api/v2/jobs/<B_jobId>`, cancels B's job, or accesses B's R2 file | Service-layer ownership check (`WHERE id = $1 AND user_id = $2`) + Supabase RLS | Security test: User A accessing User B resources -> `403`/`404` |
| SSRF | Submitting `http://169.254.169.254/...` or redirect from `spotify.link` to internal IP | Strict domain allowlist, manual redirect handling (`redirect: 'manual'`, max 3 hops), DNS resolution check blocking RFC1918/loopback/link-local/metadata IPs | Unit & security test with private/metadata IP URLs -> `400` |
| Path Traversal | `fileName=../../etc/passwd` or symlink escape in temp dir | UUID-based R2 object keys (never user filenames on disk); canonical path validation in worker temp sandboxes | Security test with traversal & encoded payloads -> `400`/`404` |
| Command Injection | Malicious characters in URL, track title, or tag fields passed to `yt-dlp` / `ffmpeg` | `spawn(bin, args, { shell: false })`, strict `zod` regex/enum validation, `--` separator before URLs | Security test injecting `; rm -rf`, `$(...)`, backticks -> rejected or treated literally |
| XSS & CSRF | Malicious metadata/lyrics rendered in DOM, or cross-site cookie posts | Keep `escapeHtml` everywhere, strict CSP (`script-src 'self'`), Bearer JWT in `Authorization` header (or `HttpOnly; Secure; SameSite=Lax` + CSRF token) | Security audit + automated header assertions |
| Resource Exhaustion / Abuse | Spamming `/jobs`, `/convert`, `/trim`, oversized payloads | Redis-backed rate limits, per-user active job & daily quota caps, bounded BullMQ queues, `100kb` default JSON body limit | Load & quota exhaustion tests -> `429` |
| Credential Leakage | Leaking `.env`, R2 keys, Supabase `service_role` key, stack traces | `.env.example` placeholders only; never ship `service_role` or R2 keys to Vercel; redact secrets in logs; generic 500 error responses | CI secret scan + production error payload check |

---

## 3. Assumptions Requiring Validation
- Bearer token (Supabase session access token in memory/session with auto-refresh) vs `HttpOnly` cookie proxy across Vercel (`web.domain`) and Railway (`api.domain`). If custom subdomains under the same apex domain are used (`app.example.com` + `api.example.com`), `HttpOnly; Secure; SameSite=Lax; Domain=.example.com` cookies are feasible; otherwise Authorization Bearer header + strict CSP is recommended.

---

## 4. Proposed Changes & Decisions Requiring Approval
- Rotate the Spotify Client ID/Secret currently stored in `data/config.json` before moving to production.
- Choose session transport model (Bearer JWT vs Same-Site Apex Domain Cookies) based on planned Vercel/Railway custom domains.
- Address `archiver@7.0.1` moderate `glob`/`minimatch` audit advisories (upgrade to `archiver@8.x` or switch to `yazl` / direct ZIP stream without `glob`).
