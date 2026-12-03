<div align="center">

<img src="public/logo.svg" alt="SpoDown Studio Pro Logo" width="116" height="116" />

# SpoDown Studio Pro 2.0

**Nền tảng quản lý âm nhạc, phân tích nguồn nhạc & xử lý âm thanh đa người dùng chuẩn Production Cloud + Local Studio**

[![Ngôn ngữ: Tiếng Việt](https://img.shields.io/badge/Ng%C3%B4n%20ng%E1%BB%AF-Ti%E1%BA%BFng%20Vi%E1%BB%87t%20(Ch%C3%ADnh)-1DB954?style=for-the-badge&logo=googletranslate&logoColor=white)](README.md)
[![Language: English](https://img.shields.io/badge/Language-English%20(Secondary)-2563EB?style=for-the-badge&logo=readthedocs&logoColor=white)](README.en.md)

![Node.js](https://img.shields.io/badge/Node.js-22%2B%20ESM-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Frontend](https://img.shields.io/badge/Frontend-Vite%20%2B%20Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Backend](https://img.shields.io/badge/API%20%26%20Workers-Express%20%2B%20Railway-0B0D0E?style=flat-square&logo=railway&logoColor=white)
![Database](https://img.shields.io/badge/Database%20%26%20Auth-Supabase%20PostgreSQL-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![Queue](https://img.shields.io/badge/Queue-BullMQ%20%2B%20Redis-DC382D?style=flat-square&logo=redis&logoColor=white)
![Storage](https://img.shields.io/badge/Storage-Cloudflare%20R2-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Tests](https://img.shields.io/badge/Tests-22%2F22%20Passing-16A34A?style=flat-square&logo=checkmarx&logoColor=white)

<p>
  <a href="#-tính-năng-nổi-bật">Tính năng</a> •
  <a href="#-kiến-trúc-hệ-thống">Kiến trúc Cloud</a> •
  <a href="#-cấu-trúc-thư-mục">Cấu trúc dự án</a> •
  <a href="#-khởi-chạy-nhanh-trên-máy-cá-nhân">Chạy Local</a> •
  <a href="#-triển-khai-cloud-production">Triển khai Cloud</a> •
  <a href="#-kiểm-thử--bảo-mật">Kiểm thử & Bảo mật</a> •
  <a href="README.en.md">English Docs</a>
</p>

</div>

---

## 🌐 Phiên bản ngôn ngữ / Language Versions

- 🇻🇳 **Tiếng Việt (Bản chính):** [`README.md`](README.md) *(bạn đang xem tài liệu này)*
- 🇬🇧 **English (Secondary version):** [`README.en.md`](README.en.md) *(đồng bộ đầy đủ kiến trúc, hướng dẫn cài đặt và triển khai)*

---

## 📖 Giới thiệu dự án

**SpoDown Studio Pro 2.0** là hệ thống phân tích nguồn nhạc (**Spotify**, **YouTube**, **YouTube Music**), chuyển đổi định dạng âm thanh chất lượng cao (**MP3 / M4A / FLAC / WAV**), nhúng thẻ **ID3 / ảnh bìa / lời bài hát**, kết hợp trình phát nhạc **Music Studio** chuyên nghiệp (Equalizer 5 băng tần, Canvas Visualizer, Karaoke đồng bộ lời, Crossfade) và kiến trúc **Multi-User Cloud SaaS** sẵn sàng cho Production.

Điểm đặc biệt của dự án là **hỗ trợ song song 2 chế độ vận hành** trên cùng một codebase:
1. **Local Desktop Mode (1-Click trên Windows / LAN):** Khởi chạy ngay qua `SpoDown.bat` hoặc `npm start` — không bắt buộc database/Redis ngoài, giữ nguyên toàn bộ trải nghiệm tiện lợi trên máy cá nhân.
2. **Production Cloud Mode:** Tách biệt Frontend (**Vercel**), REST/SSE API (**Railway**), Isolated Media Workers (**Railway**), **Supabase PostgreSQL + RLS + Auth**, **Redis/Valkey + BullMQ**, **Cloudflare R2** private object storage và **GitHub Actions CI/CD**.

---

## ✨ Tính năng nổi bật

<details open>
<summary><strong>1. Phân tích nguồn & Xử lý âm thanh chuyên sâu</strong></summary>

- **Phân tích đa nguồn:** Hỗ trợ link **Spotify** (Playlist, Album, Track lẻ, short link `spotify.link`, URI `spotify:track:...`), **YouTube** và **YouTube Music**, có phân trang qua Spotify Web API.
- **Matching thông minh & minh bạch nguồn:** Chấm điểm độ khớp tiêu đề, nghệ sĩ, độ lệch thời lượng, phát hiện biến thể lệch (`live`, `remix`, `cover`, `sped up`), cảnh báo nguồn gốc lossy khi xuất sang FLAC/WAV (`classifyAudioProvenance`).
- **Chuyển đổi đa định dạng:** Xuất **MP3** (`128–320 kbps`), **M4A (AAC)**, **FLAC**, **WAV** bằng FFmpeg kèm chuẩn hóa âm lượng **EBU R128 (`-14 LUFS`)**.
- **Định danh & đóng gói:** Template đặt tên linh hoạt (`{index} - {artist} - {title}`), phân thư mục (`flat`, `artist`, `album`, `artist-album`), nhúng ID3v2 + Cover Art + Lyrics, nén **ZIP streaming** bằng `yazl` không chặn API.
- **Kiểm định đầu ra bắt buộc:** Tự động kiểm tra tồn tại file, kích thước, codec FFmpeg khớp định dạng và thời lượng hợp lệ trước khi ghi nhận hoàn tất.

</details>

<details>
<summary><strong>2. Music Studio & Trình phát tương tác</strong></summary>

- Phát trực tiếp toàn bộ thư viện hoặc nghe thử **Spotify Preview 30s** khi khả dụng.
- **Web Audio API Studio:** Bộ chỉnh âm **Equalizer 5 băng tần**, **Crossfade** mượt giữa các bài, điều chỉnh tốc độ phát (`playbackRate`) & cao độ, hẹn giờ tắt nhạc (**Sleep Timer**).
- **Trực quan hóa & Karaoke:** Sóng nhạc **Canvas Audio Visualizer** thời gian thực, hiển thị lời bài hát đồng bộ **Karaoke LRC**, chế độ toàn màn hình (**Fullscreen**), phím tắt điều khiển và tích hợp **MediaSession API** của trình duyệt/HĐH.

</details>

<details>
<summary><strong>3. Quản lý Thư viện & Công cụ Audio</strong></summary>

- Lịch sử tải xuống, danh sách yêu thích (**Favorites**), **Personal Playlists**, tìm kiếm & lọc nhanh, phát hiện bài hát trùng lặp (**Duplicate Detection**).
- Trình sửa thẻ **ID3 Tag & Cover Artwork**, công cụ cắt ghép âm thanh **Audio Trim** kèm hiệu ứng **Fade In / Fade Out**, xem thông số kỹ thuật (`codec`, `bitrate`, `sampleRate`, `channels`).
- Chuyển đổi hàng loạt (**Batch Convert**), đồng bộ playlist theo dõi tự động (**Watched Playlist Sync**), xuất danh sách **M3U8 / CSV / JSON / ZIP**, chia sẻ nhanh qua mã **QR Code**.

</details>

<details>
<summary><strong>4. Bảo mật, Đa người dùng & Vận hành Cloud</strong></summary>

- **Xác thực & Cách ly dữ liệu:** Xác thực JWT/JWKS của **Supabase Auth**, phân quyền RBAC (`user`, `admin`), chính sách **PostgreSQL Row-Level Security (RLS)** cô lập tuyệt đối tài nguyên giữa các người dùng.
- **Lưu trữ R2 an toàn:** File lưu riêng tư trên **Cloudflare R2** dưới UUID object key (`private-media/<userId>/<mediaId>.<ext>`), cấp **Presigned URL ngắn hạn** kèm xác minh quyền sở hữu và nhật ký kiểm toán (`audit_logs`).
- **Phòng thủ chủ động:** Chặn **SSRF** (IP private/loopback/metadata + kiểm tra DNS/redirect), chống **Path Traversal** & **Command Injection**, chặn bypass DRM/CAPTCHA, giới hạn hạn mức tác vụ theo ngày (`quota_daily_jobs` trả `429`), rate-limiter phân tán Redis ZSET.
- **Realtime & Phục hồi lỗi:** Giao thức **SSE** kèm `Last-Event-ID` replay từ PostgreSQL `job_events` + Redis Pub/Sub; cơ chế **Transactional Outbox Reconciler** tự khôi phục job kẹt khi worker khởi động lại.
- **Quan sát & Sao lưu:** Structured JSON Logging tự ẩn secret/chữ ký URL, **Prometheus Metrics**, cảnh báo SLO, và script backup/restore CSDL có kiểm tra chữ ký **SHA-256**.

</details>

---

## 🏗 Kiến trúc hệ thống

```mermaid
flowchart LR
    User["Trình duyệt / PWA"] -->|HTTPS| Web["apps/web\n(Vite Frontend on Vercel)"]
    Web -->|REST API + SSE\nBearer JWT| API["apps/api\n(Express API v2 on Railway)"]
    API -->|RLS + SQL| DB[("Supabase PostgreSQL\n& Auth")]
    API -->|Enqueue + Pub/Sub| Redis[("Redis / Valkey\nBullMQ")]
    API -->|Presigned URL| R2[("Cloudflare R2\nPrivate Buckets")]
    Redis -->|Consume 7 Queues| Worker["apps/worker\n(Isolated Media Worker\nFFmpeg + yt-dlp + yazl)"]
    Worker -->|Update State & Events| DB
    Worker -->|Upload Verified Media & ZIP| R2
```

### Luồng Queue chuyên biệt trong BullMQ

| Queue | Nhiệm vụ chính | Concurrency mặc định |
|---|---|---|
| `source-analysis` | Phân tích metadata Spotify / YouTube / YouTube Music | 6 |
| `media-acquisition` | Điều phối tác vụ tải & thu thập luồng âm thanh hợp lệ | 3 |
| `audio-processing` | Transcode FFmpeg, `-14 LUFS` loudnorm, cắt clip (`trim-media`) | 2 |
| `metadata-processing` | Tìm kiếm lyrics & ghi thẻ ID3v2 / ảnh bìa | 4 |
| `exports` | Nén gói **ZIP** streaming (`yazl`) & upload lên R2 `exports/` | 2 |
| `playlist-sync` | Đồng bộ nguồn playlist đang theo dõi | 3 |
| `cleanup` | Dọn dẹp file tạm local `/tmp` và R2 TTL hết hạn | 2 |

---

## 📂 Cấu trúc thư mục

```text
spo-dowlod/
├── apps/
│   ├── web/                 # Frontend Vite + Vanilla ES Modules (triển khai Vercel)
│   ├── api/                 # Express REST/SSE API v2, Health, Middleware (triển khai Railway)
│   └── worker/              # Isolated BullMQ Media Worker + /health (triển khai Railway)
├── packages/
│   ├── shared/              # SSRF/IP validator, validation options, JOB_STATES, AppError
│   ├── database/            # PostgreSQL pool, migrations 001 & 002 (RLS), repositories
│   ├── auth/                # Supabase JWT/JWKS verifier & RBAC middleware
│   ├── queue/               # BullMQ registry, 13-state machine, Pub/Sub SSE broker, Outbox
│   ├── storage/             # Cloudflare R2 S3 client, UUID keys, presign lifecycle & memory driver
│   ├── media/               # Audio provenance, matching scorer, DRM/bot policy, FFmpeg verifier, yazl ZIP
│   └── observability/       # Structured JSON logger (redaction), metrics & Prometheus exporter
├── server/                  # Core legacy adapters tương thích 100% chế độ Local & API v1/v2
├── public/                  # Giao diện tĩnh legacy & logo thương hiệu (logo.svg)
├── scripts/
│   ├── run-migrations.js    # CLI chạy SQL migration theo version & advisory lock
│   ├── migrate-json-to-pg.js# Di trú an toàn data JSON cũ -> PostgreSQL (có backup & quarantine)
│   └── backup-restore-db.js # Snapshot & phục hồi CSDL kèm kiểm định SHA-256
├── infra/
│   ├── docker/              # api.Dockerfile & worker.Dockerfile (Node 22 + FFmpeg + yt-dlp)
│   ├── railway/             # api.railway.toml & worker.railway.toml
│   └── vercel/              # vercel.json (SPA rewrite & security headers)
├── .github/workflows/       # ci.yml, deploy-staging.yml, deploy-production.yml
├── docs/
│   ├── architecture/        # 10 tài liệu kiểm toán, threat model, baseline & acceptance criteria
│   ├── deployment/          # STAGING_PRODUCTION_SETUP.md & ROLLBACK_PLAN.md
│   └── operations/          # RUNBOOKS.md & BACKUP_RESTORE.md
├── tests/                   # unit/, integration/, security/, performance/, e2e/
├── SpoDown.bat              # Khởi chạy 1-click trên Windows (Local Mode)
└── SpoDown-Public.bat       # Khởi chạy Public Mode bảo vệ máy chủ
```

---

## 🚀 Khởi chạy nhanh trên máy cá nhân

### Yêu cầu môi trường

- **Node.js `>= 22`** (ESM workspaces)
- **Python 3** + `yt-dlp` & `yt-dlp-ejs` (để tải nguồn YouTube/YouTube Music khi chạy local hoặc worker):
  ```bash
  python -m pip install yt-dlp yt-dlp-ejs
  ```
- **FFmpeg** (đã kèm sẵn qua `ffmpeg-static`, hoặc dùng `ffmpeg` hệ thống trong Docker/Linux)

### Cách 1: Windows 1-Click

- **Dùng cá nhân (Local):** Double-click [`SpoDown.bat`](SpoDown.bat) → tự động mở giao diện tại `http://localhost:3000`.
- **Mở Public qua LAN / Tunnel:** Double-click [`SpoDown-Public.bat`](SpoDown-Public.bat) (tự bật `PUBLIC_MODE=true`, rate limiting IP, khóa API hệ thống và tự dọn file tạm).

### Cách 2: Terminal / Developer

```bash
# 1. Cài đặt toàn bộ dependencies cho monorepo workspaces
npm install

# 2. Tạo file cấu hình môi trường (tùy chọn cho Cloud Mode)
cp .env.example .env

# 3. Khởi chạy API + Web tại http://localhost:3000
npm start

# Hoặc build riêng Frontend Vite (apps/web)
npm run build:web
```

---

## ☁️ Triển khai Cloud Production

Toàn bộ tài liệu cấu hình môi trường tách biệt **Staging** và **Production** (Vercel + Railway API + Railway Worker + Supabase PostgreSQL/Auth + Redis + Cloudflare R2 CORS) nằm tại:

- 📘 **Hướng dẫn triển khai:** [`docs/deployment/STAGING_PRODUCTION_SETUP.md`](docs/deployment/STAGING_PRODUCTION_SETUP.md)
- 🔄 **Kế hoạch Rollback:** [`docs/deployment/ROLLBACK_PLAN.md`](docs/deployment/ROLLBACK_PLAN.md)
- 🛠 **Runbook vận hành & xử lý sự cố:** [`docs/operations/RUNBOOKS.md`](docs/operations/RUNBOOKS.md)
- 💾 **Sao lưu & Phục hồi dữ liệu:** [`docs/operations/BACKUP_RESTORE.md`](docs/operations/BACKUP_RESTORE.md)

### Danh sách lệnh npm chính

| Lệnh | Mô tả |
|---|---|
| `npm start` | Chạy server hợp nhất tại cổng `3000` (tương thích Local & Cloud) |
| `npm run start:api` | Chạy dịch vụ API (`apps/api/src/index.js`) |
| `npm run start:worker` | Chạy dịch vụ Worker xử lý nền (`apps/worker/src/index.js`) |
| `npm run dev:web` / `npm run build:web` | Phát triển & đóng gói Frontend Vite (`apps/web/dist`) |
| `npm run db:migrate` | Chạy migration PostgreSQL (`001_initial_schema.sql`, `002_rls_policies.sql`) |
| `npm run db:backup` / `npm run db:restore` | Xuất & phục hồi snapshot CSDL có kiểm chứng `SHA-256` |
| `npm test` | Chạy toàn bộ test (Unit, Integration, Security, Load Benchmark, E2E) |
| `npm run test:load` | Chạy riêng benchmark tải đồng thời 10 / 50 / 100 người dùng |
| `npm run lint:syntax` | Kiểm tra cú pháp toàn bộ entrypoint chính |

---

## 🧪 Kiểm thử & Bảo mật

```bash
npm run lint:syntax && npm run build:web && npm test
```

Kết quả kiểm chứng hiện tại (**22/22 bài test PASS**, sử dụng `pg-mem` mô phỏng PostgreSQL, driver R2 in-memory kết hợp **FFmpeg thật (`ffmpeg-static`)** khi chạy offline):

| Nhóm kiểm thử | Phạm vi xác minh | Tệp test |
|---|---|---|
| **Unit** | SSRF IP/URL validator, làm sạch tên file, CORS allowlist, error masking, `/api/v2/health/*` | [`tests/unit/`](tests/unit/) |
| **Integration** | SQL migration + RLS, di trú JSON -> PG, máy trạng thái 13 bước, outbox recovery, pipeline FFmpeg + SSE `Last-Event-ID` + ZIP + Trim | [`tests/integration/`](tests/integration/) |
| **Security** | Cô lập user (JWT/RBAC/BOLA), chặn truy cập chéo Presigned R2 URL, ma trận SSRF, quota `429`, redaction log, xác minh backup SHA-256 | [`tests/security/`](tests/security/) |
| **Performance** | Kiểm thử tải đồng thời **10 / 50 / 100 concurrent users** (100% HTTP 200, 0 lỗi 5xx, 0 SLO alert) | [`tests/performance/load-benchmark.test.js`](tests/performance/load-benchmark.test.js) |
| **E2E Smoke** | Luồng khép kín Web build → API → Auth → Queue → FFmpeg Worker → R2 → SSE → Playlist → ZIP → Soft Delete | [`tests/e2e/cloud-smoke.test.js`](tests/e2e/cloud-smoke.test.js) |

---

<div align="center">

Phát triển bởi **SpoDown Engineering** · [English README](README.en.md) · [Kiến trúc & Audit Docs](docs/architecture/)

</div>
