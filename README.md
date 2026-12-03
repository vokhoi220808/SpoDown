# SpoDown Studio Pro — Tải Spotify & YouTube Playlist sang MP3 / FLAC

Trang web hỗ trợ nhập link **Spotify**, **YouTube**, hoặc **YouTube Music** (Playlist, Album, Bài hát lẻ) để tải toàn bộ nhạc về dưới dạng **MP3 / M4A / FLAC / WAV**, nhúng ảnh bìa & lời bài hát ID3, kèm trình phát nhạc chuyên nghiệp.

## Yêu cầu môi trường
- Node.js (đã cài `express`, `archiver`, `ffmpeg-static`, `node-id3`, `qrcode`)
- Python 3 + `yt-dlp` & `yt-dlp-ejs` (`python -m pip install yt-dlp yt-dlp-ejs`)

## Khởi chạy nhanh
- **Trên Windows (1-click):** Double-click `SpoDown.bat` (tự bật server & mở trình duyệt tại `http://localhost:3000`).
- **Hoặc qua Terminal:**
  ```bash
  npm start
  ```

## Triển khai Public cho mọi người sử dụng
Khi mở public cho người dùng Internet (qua Nginx, Cloudflare Tunnel, VPS, Docker...):
- Chạy bằng `SpoDown-Public.bat` hoặc đặt biến môi trường:
  ```bash
  PUBLIC_MODE=true AUTO_CLEANUP_HOURS=12 PORT=3000 node server/index.js
  ```
- **Chế độ Public (`PUBLIC_MODE=true`) tự động bảo vệ máy chủ:**
  - Khóa toàn bộ API thao tác hệ thống (`pick-folder`, `open-folder`, thay đổi `customDir`, chỉnh `config`, xóa file trên ổ đĩa).
  - Bật giới hạn tốc độ theo IP (rate limiting) cho `/api/inspect` và `/api/jobs`.
  - Tự động dọn dẹp file tải tạm sau `AUTO_CLEANUP_HOURS` giờ (mặc định `12` giờ ở chế độ Public).
  - Hỗ trợ `ADMIN_TOKEN=<bí-mật>` nếu quản trị viên muốn gửi header `x-admin-token` từ xa.
