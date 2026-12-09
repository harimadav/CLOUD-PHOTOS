# 42 — Phase 8.3: Secure Media Delivery Endpoints

- **Endpoints:** `GET /api/media/:id/content` (inline, `Cache-Control: private, max-age=300`), `GET /api/media/:id/download` (attachment, `Cache-Control: private, no-store`), `GET /api/media/:id/thumbnail` (photo inline; `415 UNSUPPORTED_THUMBNAIL` for video since FFmpeg is not installed).
- **Security & Concurrency:** All endpoints require `authenticate`, enforce `user_id = req.user.id` and `status = 'active'` via `getTrustedMediaForDelivery()`, sanitize `Content-Disposition` filenames, set `X-Content-Type-Options: nosniff`, and bound concurrent Telegram downloads (`MAX_CONCURRENT_DOWNLOADS = 3`, process-local).
- **Limitations:** Full-buffer delivery (no HTTP `Range` / `206 Partial Content`); image resizing (`sharp`) not installed.
- **Tests:** `npm run lint` and `node --test tests/media/*.test.js tests/upload/*.test.js` (`20/20` passed).
