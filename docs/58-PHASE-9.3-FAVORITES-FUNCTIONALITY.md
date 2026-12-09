# Phase 9.3 — Complete Favorites Functionality

## 1. Backend Changes
- **`backend/src/services/mediaMetadataService.js`:**
  - Extended `parseListQuery` and `listUserMedia` to support `favorite=true` (`favoriteOnly`), filtering `.eq('is_favorite', true)` on `status = 'active'` media owned by `req.user.id`.
  - Added `updateUserMediaFavorite({ userId, mediaId, isFavorite })`: validates UUID and boolean `is_favorite`, enforces `user_id = req.user.id` and `status = 'active'`, updates only `is_favorite`, and returns `serializeMediaItem(data)` (or `404 MEDIA_NOT_FOUND`).
- **`backend/src/controllers/mediaMetadataController.js`:** Added `toggleFavorite`.
- **`backend/src/routes/mediaRoutes.js`:** Added `PATCH /api/media/:id/favorite` behind `authenticate`.

## 2. Frontend Changes
- **`frontend/src/services/mediaService.js`:** Added `favorite` query param to `fetchMediaList` and added `updateMediaFavorite(mediaId, isFavorite)`.
- **`frontend/src/components/gallery/MediaPreviewModal.jsx`:** Added Favorite heart button immediately before Download in the top toolbar with filled/outlined states, `togglingFavorite` duplicate-click guard, optimistic update, and rollback on error.
- **`frontend/src/pages/PhotosPage.jsx`:** Wired `onFavoriteChange` to update `items` in-place without a page reload.
- **`frontend/src/pages/FavoritesPage.jsx`:** Implemented authenticated favorites listing (`fetchMediaList({ limit: 50, favorite: true })`), `DateGroup`, `MediaPreviewModal`, `Load More` pagination, immediate removal when unfavorited, and `EmptyState` (`icon="favorite"`, "Browse Photos" action).

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS — locally tested** (32/32 passed, exit code 0), including `backend/tests/media/favorites.test.js`.
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS — locally tested** (2/2 passed, exit code 0).
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** **PASS — locally tested** (0 errors, 0 warnings, exit code 0).
- **Live browser verification:** **NOT VERIFIED** in this turn.

## 4. Frontend Blob Cache Memory Safety & Isolation (`frontend/src/services/mediaService.js`)
- **User-scoped keys:** Both `thumbnailBlobCache` and `contentBlobCache` are keyed by `${userId}:${mediaId}` (derived from the active Supabase session), preventing cross-account cache leakage.
- **Byte-based eviction:** `contentBlobCache` enforces `MAX_CONTENT_ENTRY_BYTES = 10 MiB` (large videos are not retained in cache), `MAX_CONTENT_TOTAL_BYTES = 50 MiB`, and `MAX_CONTENT_ENTRIES = 30` with FIFO eviction.
- **Invalidation:** Exports `clearMediaBlobCaches()` (for logout/account switch) and `invalidateMediaBlobCache(mediaId)` (for permanent deletion).
- **Error isolation:** Failed HTTP responses (`!response.ok`) are never cached.
