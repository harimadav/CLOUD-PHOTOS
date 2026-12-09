# Phase 10 — Architecture & Implementation Plan (Stage 10.1)

## 1. Search Architecture
- **Endpoint:** Extend `GET /api/media` (`parseListQuery` + `listUserMedia` in `backend/src/services/mediaMetadataService.js`) to accept `search` (string, trimmed, max 100 chars).
- **Query behavior:** Case-insensitive partial filename match via Supabase `.ilike('file_name', `%${escaped}%`)` (escaping `%` and `_`), combined with existing `user_id = req.user.id`, `status` (defaults to `'active'`), `mediaType`, `favorite`, and cursor pagination.
- **Frontend:** `Header.jsx` / `PhotosPage.jsx` debounced search input (350 ms) + `AbortController` to cancel stale requests + clear button returning to the normal Day/Week/Month/Year gallery.

## 2. Bulk Selection Architecture
- **Hook:** `useBulkSelection(items)` in `frontend/src/hooks/useBulkSelection.js` (local `Set` of selected IDs, `toggleSelect`, `selectAllLoaded`, `clearSelection`, auto-pruning stale IDs when `items` changes).
- **UI:** Contextual bulk-action toolbar rendered only when `selectedCount > 0` (selected count, Select All, Clear, Move to Trash / Restore / Delete / Download ZIP).

## 3. Bulk Trash, Restore & Permanent Deletion APIs
All routes behind `authenticate`, `req.user.id` derived from JWT, max batch size **50** media IDs:
- `POST /api/media/bulk/trash` — `{ mediaIds: string[] }` → calls `trashUserMedia` per ID, returns `{ succeeded: string[], failed: Array<{ id, code, message }> }`.
- `POST /api/media/bulk/restore` — `{ mediaIds: string[] }` → calls `restoreUserMedia` per ID, returns `{ succeeded, failed }`.
- `POST /api/media/bulk/delete` — `{ mediaIds: string[] }` → calls `permanentlyDeleteUserMedia` sequentially/bounded (concurrency 2), stops on `TELEGRAM_FLOOD_WAIT`, returns `{ succeeded, failed, floodWaitHit, retryAfterSeconds }`.

## 4. Bulk ZIP Download Architecture
- **Endpoint:** `POST /api/media/bulk/download` — `{ mediaIds: string[] }` (max **20** files, max **200 MiB** aggregate uncompressed size).
- **Library:** `archiver` (to be installed in Stage 10.7) streaming ZIP entries directly to the Express `res` (`Content-Type: application/zip`, `Content-Disposition: attachment; filename="cloud-photos-download-YYYY-MM-DD.zip"`).
- **Memory & Safety:** Fetches one file at a time (or bounded concurrency 1–2) via `fetchMediaBytesForUser()`, sanitizes entry filenames against path traversal, deduplicates colliding filenames (`photo (1).png`), and aborts cleanly on client disconnect or `FLOOD_WAIT`.

## 5. Database Migration Decision
- **NO DATABASE MIGRATION REQUIRED.** Existing `media` indexes (`idx_media_user_status`, `idx_media_purge_at`) and columns (`file_name`, `status`, `trashed_at`, `purge_at`) are sufficient.

## 6. Implementation Sequence
- **Stage 10.2:** Backend Search API (`GET /api/media?search=...`) + unit tests.
- **Stage 10.3:** Frontend Search Interface (debounced input, `AbortController`, search results state).
- **Stage 10.4:** Bulk Selection System (`useBulkSelection` hook + contextual toolbar).
- **Stage 10.5:** Bulk Trash & Restore (`POST /api/media/bulk/trash`, `POST /api/media/bulk/restore`).
- **Stage 10.6:** Bulk Permanent Deletion (`POST /api/media/bulk/delete` + confirmation).
- **Stage 10.7:** Bulk ZIP Download (`archiver` + `POST /api/media/bulk/download`).
- **Stage 10.8–10.10:** UI integration, full regression/security testing, and final documentation.
