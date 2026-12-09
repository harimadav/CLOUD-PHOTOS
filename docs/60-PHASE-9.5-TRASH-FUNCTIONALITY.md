# Phase 9.5 — Trash Functionality: Codebase & Database Audit (Stage 9.5.0)

## 1. Existing Frontend Findings
- `frontend/src/pages/TrashPage.jsx`: **NOT IMPLEMENTED** (static placeholder with `trashedItems = []` and `TrashInformationBanner`).
- Reusable components available: `ConfirmationDialog.jsx`, `EmptyState.jsx` (`icon="delete"`), `MediaThumbnail.jsx`, `MediaPreviewModal.jsx`, and `invalidateMediaBlobCache(mediaId)` in `mediaService.js`.

## 2. Existing Backend & Jobs Findings
- `backend/src/routes/mediaRoutes.js`: No trash, restore, or permanent-delete routes exist yet (**NOT IMPLEMENTED**).
- `backend/src/integrations/telegram/`: No `deleteMessages` service exists yet (**NOT IMPLEMENTED**). `telegramClientManager.js` provides `getTelegramClient()`, `normalizeTelegramChannelId()`, `recordFloodWait()`, and `getRemainingFloodWaitSeconds()`.
- `backend/src/jobs/`: Empty — **48-hour automatic cleanup job is NOT IMPLEMENTED and NOT SCHEDULED**.

## 3. Database Schema Findings (Verified in Stage 9.0)
- `media` table already contains `status`, `trashed_at`, and `purge_at` columns.
- **No database migration is required** to implement Trash, Restore, and Permanent Deletion.

## 4. Proposed API Design (for Stage 9.5.1+)
- `GET /api/media?status=trashed` — List authenticated user's trashed media (`status = 'trashed'`).
- `POST /api/media/:id/trash` — Move active media to Trash (`status = 'trashed'`, `trashed_at = now()`, `purge_at = now() + 48h`). Preserves `is_favorite` and `album_media` associations; does **not** delete from Telegram.
- `POST /api/media/:id/restore` — Restore trashed media (`status = 'active'`, `trashed_at = null`, `purge_at = null`).
- `DELETE /api/media/:id` — Permanently delete trashed media: delete Telegram message first via shared `getTelegramClient()` (`client.deleteMessages`), then delete `album_media` and `media` in Supabase, and invalidate `thumbnailCache`.

## 5. Next Step
Awaiting user approval to proceed to **Stage 9.5.1 — Trash Architecture & Implementation**.

## 6. Stage 9.5.1 — Approved Architecture & Implementation Plan

### 6.1 Status Lifecycle
- `active` → `trashed` (`POST /api/media/:id/trash`): Sets `status = 'trashed'`, `trashed_at = now()`, `purge_at = now() + 48 hours`. Preserves `is_favorite`, `album_media` associations, and Telegram references.
- `trashed` → `active` (`POST /api/media/:id/restore`): Sets `status = 'active'`, `trashed_at = null`, `purge_at = null`. Restores visibility in Photos, Favorites (if `is_favorite = true`), and existing Albums.
- `trashed` → permanently deleted (`DELETE /api/media/:id` or 48h cleanup): Deletes Telegram message first via shared `getTelegramClient()`, then deletes `album_media` and `media` in Supabase, and invalidates `thumbnailCache` + frontend `invalidateMediaBlobCache(id)`.

### 6.2 Failure Recovery Strategy
- **Telegram deletion fails (network / `FLOOD_WAIT`):** Abort Supabase deletion; keep `media` row in `trashed` state so it remains recoverable/retryable; return `429` (`Retry-After`) or `502`.
- **Telegram message already missing:** Treat as already deleted in Telegram and proceed to clean up `album_media` + `media` in Supabase.
- **Telegram succeeds, Supabase fails:** Return `500 DB_ERROR` so the client/cleanup job can retry (since missing Telegram messages are treated as idempotent success on retry).

### 6.3 Database Migration Decision
- **NO DATABASE MIGRATION REQUIRED.** `media` already has `status`, `trashed_at`, and `purge_at`.

### 6.4 Proposed Implementation Sequence
1. **Stage 9.5.2 (Backend):** `telegramDeletionService.js` (`deleteTelegramMessage`), `trashMedia`, `restoreMedia`, `permanentlyDeleteMedia` in `mediaMetadataService.js` + `mediaMetadataController.js` + `mediaRoutes.js`, plus unit tests.
2. **Stage 9.5.3 (Frontend):** `trashMedia`, `restoreMedia`, `deleteMediaPermanently` in `mediaService.js`; Trash action in `MediaPreviewModal.jsx`; full `TrashPage.jsx` with Restore & Permanently Delete (`ConfirmationDialog`).
3. **Stage 9.5.4 (48h Cleanup Job):** `backend/src/jobs/trashCleanupJob.js` (batch-processes `status = 'trashed'` & `purge_at <= now()`, bounded concurrency, respects `FLOOD_WAIT`, runnable as Render Cron Job).

## 7. Stage 9.5.2 — Backend Trash, Restore & Permanent Deletion
- **Created:** `backend/src/integrations/telegram/telegramDeletionService.js` (`deleteTelegramMessage` using shared `getTelegramClient()`, `normalizeTelegramChannelId()`, `FLOOD_WAIT` cooldowns, and idempotent `MESSAGE_ID_INVALID` handling) and `backend/tests/media/trash.test.js`.
- **Modified:**
  - `backend/src/services/mediaMetadataService.js`: Added `status` (`active` | `trashed`) filtering to `parseListQuery` / `listUserMedia`, `trashUserMedia` (48h `purge_at`, preserves `is_favorite` & `album_media`), `restoreUserMedia` (conditional `status = 'trashed'` -> `active`), and `permanentlyDeleteUserMedia` (atomic `trashed`/`deleting` -> `deleting` claim, Telegram deletion first, then `album_media` + `media` deletion + `thumbnailCache.invalidate`).
  - `backend/src/controllers/mediaMetadataController.js` & `backend/src/routes/mediaRoutes.js`: Added `POST /api/media/:id/trash`, `POST /api/media/:id/restore`, and `DELETE /api/media/:id` behind `authenticate`.
- **Backend tests (`cd backend; node --test`):** **PASS** (41/41 passed, exit code 0; mocked unit tests + integration suite).
- **Backend lint (`cd backend; npm run lint`):** **PASS** (0 errors, exit code 0).
- **Live Telegram deletion:** **NOT TESTED** (per safety rules, no real user media or Telegram messages were deleted).

## 8. Stage 9.5.3 — Frontend Trash, Restore & Permanent Deletion
- **Modified:**
  - `frontend/src/services/mediaService.js`: Added `status` filter to `fetchMediaList`, plus `trashMedia(mediaId)`, `restoreMedia(mediaId)`, and `deleteMediaPermanently(mediaId)` (calls `invalidateMediaBlobCache(mediaId)` only after confirmed backend deletion).
  - `frontend/src/components/gallery/MediaPreviewModal.jsx`: Added **Move to Trash** button (`onTrash` prop) in top toolbar.
  - `frontend/src/pages/PhotosPage.jsx`: Wired `onTrash` to remove trashed items from gallery state immediately.
  - `frontend/src/pages/TrashPage.jsx`: Implemented authenticated Trash listing (`status=trashed`), `TrashInformationBanner`, 48-hour `purge_at` countdown/eligibility indicator, **Restore** button, **Delete** button (disabled before `purge_at <= now()`, opens danger `ConfirmationDialog`), `Load More` pagination, `EmptyState`, and `MediaPreviewModal`.
- **Verification:**
  - Frontend lint (`cd frontend; npm run lint`): **PASS** (0 errors, 0 warnings, exit code 0).
  - Frontend build (`cd frontend; npm run build`): **PASS** (exit code 0).
  - Frontend tests (`cd frontend; node --test tests/*.test.js`): **PASS** (2/2 passed, exit code 0).
  - Backend tests (`cd backend; node --test`): **PASS** (44/44 passed, exit code 0).
  - Backend lint (`cd backend; npm run lint`): **PASS** (0 errors, exit code 0).
  - Live browser verification: **NOT VERIFIED** in this turn.

## 9. Trash Deletion Policy Correction
- **Immediate manual deletion:** `permanentlyDeleteUserMedia()` in `backend/src/services/mediaMetadataService.js` and `TrashPage.jsx` allow the authenticated owner to permanently delete any `trashed` item at any time (even within the 48-hour window), while still rejecting `active` items with `409 INVALID_STATE`.
- **48-hour automatic deadline:** `trashUserMedia()` continues to set `purge_at = trashed_at + 48h` for the upcoming Stage 9.5.4 automatic cleanup worker.
- **Verification:** Backend tests `44/44` passed, backend ESLint `0` errors, frontend lint `0` errors, frontend build passed, frontend tests `2/2` passed.

## 10. Stage 9.5.4 — Automatic Trash Cleanup Worker
- **Created:** `backend/src/jobs/trashCleanupJob.js` (`runTrashCleanup`) and `backend/tests/jobs/trashCleanupJob.test.js`.
- **Modified:** `backend/package.json` (`"cleanup:trash": "node src/jobs/trashCleanupJob.js"`) and `backend/.env.example` (`TRASH_CLEANUP_BATCH_SIZE`, `TRASH_CLEANUP_CONCURRENCY`, `TRASH_CLEANUP_STALE_DELETION_MINUTES`).
- **Behavior:** Queries expired `trashed` records (`purge_at <= now()`) and stale `deleting` records (`updated_at <= now() - staleMinutes`) in bounded batches, reuses `permanentlyDeleteUserMedia()` with bounded concurrency, stops on `TELEGRAM_FLOOD_WAIT`, and logs a sanitized summary.
- **Render Cron Job:** Ready for future Render Cron Job invocation via `npm run cleanup:trash` (not scheduled yet).

## 11. Stage 9.5.4 Safe Scope Adjustment
- `trashCleanupJob.js` now queries **only** `status = 'trashed'`, `purge_at IS NOT NULL`, and `purge_at <= now()`.
- Automatic stale-deletion recovery (`status = 'deleting'`) is deferred until a dedicated concurrency lease mechanism is implemented; manual deletion retries remain available.
