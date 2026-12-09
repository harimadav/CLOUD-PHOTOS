# Phase 10.5 — Bulk Trash and Restore

## 1. Backend APIs (`backend/src/routes/mediaRoutes.js`)
- `POST /api/media/bulk/trash` (`bulkTrashMedia` → `bulkTrashUserMedia`): Accepts `{ mediaIds: string[] }` (1–50 UUIDs, deduplicated), reuses `trashUserMedia()` per item (`status = 'trashed'`, 48h `purge_at`, preserves `is_favorite` & `album_media`), returns `{ summary: { requested, succeeded, failed }, succeeded, failed }`.
- `POST /api/media/bulk/restore` (`bulkRestoreMedia` → `bulkRestoreUserMedia`): Accepts `{ mediaIds: string[] }` (1–50 UUIDs, deduplicated), reuses `restoreUserMedia()` per item (`status = 'active'`, clears `trashed_at` & `purge_at`), returns `{ summary, succeeded, failed }`.

## 2. Frontend Integration
- `frontend/src/services/mediaService.js`: Added `bulkTrashMedia()` and `bulkRestoreMedia()`.
- `frontend/src/pages/PhotosPage.jsx`: Added **Move to Trash** in `BulkSelectionToolbar` + `ConfirmationDialog`, removing succeeded items and pruning selection.
- `frontend/src/pages/TrashPage.jsx`: Integrated `useBulkSelection` + `BulkSelectionToolbar` with **Restore Selected** + `ConfirmationDialog`.

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS** (53/53 passed, 0 failed, exit code `0`), including `backend/tests/media/bulkTrashRestore.test.js`.
- **Backend ESLint (`cd backend; npm run lint`):** **PASS** (0 errors, exit code `0`).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS** (2/2 passed, exit code `0`).
- **Frontend ESLint (`cd frontend; npm run lint`):** **PASS** (0 errors, 0 warnings, exit code `0`).
- **Frontend build (`cd frontend; npm run build`):** **PASS** (exit code `0`).
