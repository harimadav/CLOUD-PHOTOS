# 06 — Security Architecture

## 1. Authentication & Authorization
- **Authentication:** Managed by Supabase Auth. Every `/api/*` request must include a valid Supabase JWT in the `Authorization: Bearer <token>` header.
- **Authorization:** Backend middleware verifies the JWT and attaches `req.user.id`. Every controller/service query explicitly filters by `user_id = req.user.id`. Changing a media ID in a URL or API call returns `403 Forbidden` or `404 Not Found` if owned by another user.

## 2. Multi-User Data Isolation
- **Application Layer:** All Express services enforce `user_id` ownership before reading, streaming, modifying, or deleting any record.
- **Database Layer (Defense-in-Depth):** Supabase Row Level Security (RLS) policies restrict `SELECT`, `INSERT`, `UPDATE`, and `DELETE` to `auth.uid() = user_id`, and column-level privileges restrict `authenticated` updates to `profiles(display_name, avatar_url)` and `media(is_favorite)`.

## 3. Credential & Secret Protection
- **Backend-Only Secrets:** `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_SESSION`, `TELEGRAM_CHANNEL_ID`, and `SUPABASE_SERVICE_ROLE_KEY` are stored exclusively in backend environment variables.
- **Frontend-Safe Variables:** Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are exposed to the browser.
- **Git Protection:** `.gitignore` excludes `.env`, `.env.*`, `*.session`, and key files.

## 4. Input, File & API Security
- **Input Validation:** All route params, query params, and JSON bodies are validated in `backend/src/validators/`.
- **File Validation:** Uploads are validated for allowed image/video MIME types and maximum file size limits before forwarding to Telegram.
- **Secure Media Streaming:** Media is streamed through the authenticated backend (`/api/media/:id/content` and `/download`), never exposing Telegram channel IDs or direct Telegram links.
- **Error Handling:** Production error responses sanitize stack traces and internal service details to prevent leaking secrets.
- **Rate Limiting:** Express rate-limiting middleware will be applied to upload and auth-sensitive endpoints in Phase 5/14.
