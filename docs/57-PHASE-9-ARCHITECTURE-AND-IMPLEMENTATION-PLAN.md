# Phase 9 — Architecture Review & Detailed Implementation Plan (Stage 9.1)

## 1. Executive Summary
This document defines the architecture and implementation plan for **Phase 9 (Complete UI Enhancement, Albums, Favorites & Trash)** under the **official 13-phase roadmap** (where original Phases 10 and 11 are merged into Phase 9, and original Phases 12–15 become Phases 10–13).

## 2. Findings from Stage 9.0
- **Working:** Authentication, Photos gallery & date grouping, multi-file upload queue, shared Telegram client manager (`telegramClientManager.js`), image thumbnails + browser-side video thumbnails, full-size preview, zoom/pan, video playback, original download, and light/dark theme.
- **Not Implemented:** Favorites toggle & `FavoritesPage`, Albums CRUD & `AlbumsPage`, Trash/Restore & `TrashPage`, and permanent Telegram + Supabase deletion.

## 3. Verified Database Architecture
- **`media`:** `id`, `user_id`, `file_name`, `media_type`, `mime_type`, `file_size`, `file_extension`, `telegram_channel_id`, `telegram_message_id`, `telegram_file_id`, `status` (`active` | `trashed`), `is_favorite` (boolean), `trashed_at`, `purge_at` (48-hour retention), `created_at`, `updated_at`.
- **`albums`:** Exists in Supabase; stores user-owned album records (`id`, `user_id`, `name`, `created_at`, `updated_at`).
- **`album_media`:** Exists in Supabase; stores album-to-media associations (`album_id`, `media_id`).
- **Security:** Backend uses `supabaseAdmin` (service-role) and **must** enforce `user_id = req.user.id` on every query/mutation.
- **Migration Decision:** **NO DATABASE MIGRATION REQUIRED.** All required tables (`media`, `albums`, `album_media`) and columns (`is_favorite`, `status`, `trashed_at`, `purge_at`) already exist.

## 4. Favorites Architecture
- **Endpoint:** `PATCH /api/media/:id/favorite` (authenticated, validates UUID, verifies `user_id = req.user.id` and `status = 'active'`, body `{ is_favorite: boolean }`, returns updated serialized media).
- **Listing:** Reuse `GET /api/media?favorite=true` (or filter `is_favorite = true` & `status = 'active'`).
- **Frontend:** Heart icon button in `MediaPreviewModal.jsx` top toolbar near Download; `FavoritesPage.jsx` loads `favorite=true` items and updates immediately on toggle.

## 5. Albums Architecture
- **Rule:** Adding media to an album creates an `album_media` association only — never re-uploads to Telegram.
- **Endpoints (`/api/albums`):**
  - `GET /api/albums` — list user's albums with item count and cover media ID.
  - `POST /api/albums` — create album (`name` required, non-empty, trimmed) + optional `mediaIds[]` (ownership-verified).
  - `GET /api/albums/:id` — get album details + active associated media (`status = 'active'`).
  - `PATCH /api/albums/:id` — rename album.
  - `DELETE /api/albums/:id` — delete album and its `album_media` rows; original `media` and Telegram files remain intact.
  - `POST /api/albums/:id/media` — add `mediaIds[]` (deduplicated, ownership-verified).
  - `DELETE /api/albums/:id/media/:mediaId` — remove association only.
- **Frontend:** `AlbumsPage.jsx`, `AlbumDetailPage.jsx` (or view), `CreateAlbumModal.jsx`, `EditAlbumModal.jsx`, `AddMediaToAlbumModal.jsx`.

## 6. Trash & Restore Architecture
- **Visibility Rules:**
  - `active` + `is_favorite=false`: Photos (Visible), Albums (If associated), Favorites (Hidden), Trash (Hidden).
  - `active` + `is_favorite=true`: Photos (Visible), Albums (If associated), Favorites (Visible), Trash (Hidden).
  - `trashed`: Photos (Hidden), Albums (Hidden), Favorites (Hidden), Trash (Visible).
  - `permanently deleted`: Hidden everywhere.
- **Endpoints:**
  - `GET /api/media?status=trashed` (or `GET /api/media/trash`) — list trashed items.
  - `POST /api/media/:id/trash` — set `status = 'trashed'`, `trashed_at = now()`, `purge_at = now() + 48h`. Preserves `is_favorite` and `album_media` associations. Does **not** delete from Telegram.
  - `POST /api/media/:id/restore` — set `status = 'active'`, `trashed_at = null`, `purge_at = null`.

## 7. Permanent Deletion Architecture (`DELETE /api/media/:id`)
1. Authenticate user (`req.user.id`), validate UUID, verify ownership and `status = 'trashed'`.
2. Retrieve trusted `telegram_channel_id` and `telegram_message_id` from Supabase.
3. Delete Telegram message using shared `getTelegramClient()` (`client.deleteMessages(entity, [numericMsgId], { revoke: true })`).
   - Respect `FLOOD_WAIT` via `telegramClientManager.js` (return `429` + `Retry-After`).
   - If Telegram deletion fails: abort, keep Supabase record recoverable, return `502`.
4. If Telegram deletion succeeds (or message is already missing): delete `album_media` associations and delete `media` row in Supabase.
5. Invalidate `thumbnailCache` entry.

## 8. Hard-Refresh Performance Plan
- **Bottleneck:** `MediaThumbnail.jsx` currently fetches the full video buffer (`/api/media/:id/content`) on mount for every video card to generate a frame.
- **Optimizations:**
  - Bound concurrent video thumbnail extractions (e.g., max 1–2 at a time) and cache generated JPEG thumbnail `Blob` URLs in memory for the session.
  - Use targeted React state updates after Favorite/Album/Trash/Restore mutations instead of full-page reloads.

## 9. Implementation Sequence
1. **Stage 9.2:** UI design & responsive polish (`AppShell`, `Sidebar`, `ConfirmationDialog`).
2. **Stage 9.3:** Favorites (`PATCH /api/media/:id/favorite`, `MediaPreviewModal` heart, `FavoritesPage`).
3. **Stage 9.4:** Albums (`/api/albums` routes/service/controller + `AlbumsPage` & modals).
4. **Stage 9.5:** Trash & Restore (`POST /api/media/:id/trash`, `POST /api/media/:id/restore`, `TrashPage`).
5. **Stage 9.6:** Permanent Deletion (`DELETE /api/media/:id` with Telegram + Supabase coordination).
6. **Stage 9.7–9.10:** Performance optimization, integration/regression/security testing, responsive check, and final documentation.
