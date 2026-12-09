# Phase 10.5 — Critical Fixes, Date-Based Search & Image Loading Performance

## 1. Bulk Trash & Restore
- Verified `PhotosPage.jsx`, `TrashPage.jsx`, `useBulkSelection.js`, `mediaService.js`, and `mediaMetadataService.js` pass and validate string UUID arrays (`mediaIds`).

## 2. Date-Based Search (`year`, `month`, `day`)
- **Backend (`mediaMetadataService.js` & `mediaMetadataController.js`):** Added `year` (1970–2100), `month` (1–12, requires `year`), and `day` (1–maxDay, requires `year` + `month`) validation in `parseListQuery()` and UTC `[startDate, endDate)` range filtering on `created_at` in `listUserMedia()`.
- **Frontend (`mediaService.js` & `SearchResultsPage.jsx`):** Added `year`, `month`, `day` parameters to `fetchMediaList()` and progressive Year / Month / Day `<select>` dropdowns + Clear date button on `SearchResultsPage.jsx`.

## 3. Image Loading Performance & `503` Elimination
- **Root Cause:** `backend/src/services/mediaDeliveryService.js` enforces `MAX_CONCURRENT_DOWNLOADS = 3`, so firing 8–10 simultaneous thumbnail requests from the gallery caused requests 4–10 to fail with `503 SERVICE_BUSY`.
- **Fix (`frontend/src/services/mediaService.js`):** Added `enqueueThumbnailFetch()` (bounded to `MAX_CONCURRENT_THUMBNAIL_FETCHES = 3`) and `thumbnailInFlight` deduplication in `fetchAuthenticatedThumbnailBlobUrl()`.

## 4. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS** (54/54 passed, 0 failed, exit code `0`).
- **Backend ESLint (`cd backend; npm run lint`):** **PASS** (0 errors, exit code `0`).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS** (2/2 passed, exit code `0`).
- **Frontend ESLint (`cd frontend; npm run lint`):** **PASS** (0 errors, 0 warnings, exit code `0`).
- **Frontend build (`cd frontend; npm run build`):** **PASS** (exit code `0`).


---

## Stage 10.5 Follow-up Verification (Tasks 1–5)

### Task 1 — Bulk Trash UUID Error Verification
1. **What values are stored in the selection `Set`?**
   - `useBulkSelection` stores string UUIDs (`item?.id`). `PhotosPage.jsx` and `TrashPage.jsx` pass `onSelect={(item) => toggleSelection(item?.id)}` into `DateGroup.jsx` -> `MediaGrid.jsx` -> `MediaThumbnail.jsx`.
   - `MediaThumbnail.jsx` calls `onSelect?.(item)` with the media object, and `toggleSelection(item?.id)` extracts `item.id` (a UUID string) into the `Set`.
   - `useBulkSelection` exposes `selectedIds: Array.from(selectedSet)`.
2. **Trace through frontend request and backend validation:**
   - `PhotosPage.jsx` calls `bulkTrashMedia(selectedIds)` and `TrashPage.jsx` calls `bulkRestoreMedia(selectedIds)`.
   - `mediaRoutes.js` mounts `router.post('/bulk/trash', authenticate, bulkTrashMedia)` and `router.post('/bulk/restore', authenticate, bulkRestoreMedia)` **before** `router.get('/:id', authenticate, getMediaById)`.
   - `mediaMetadataService.js` (`normalizeBulkMediaIds`) validates a non-empty array of `<= 50` IDs, deduplicates them, and delegates each ID to `trashUserMedia` / `restoreUserMedia`, which validate `UUID_REGEX.test(String(mediaId || ''))`.
   - Conclusion: The current codebase stores and sends valid UUID strings (`string[]`), and `POST /api/media/bulk/trash` is not shadowed by `/:id`. Any earlier `400 Invalid media ID format.` in the browser would only occur if a non-UUID value were passed or if an older backend/frontend bundle was still running.

### Task 2 — Date Filter Accuracy
- `listUserMedia` in `backend/src/services/mediaMetadataService.js` computes `year`, `month`, and `day` boundaries using `Date.UTC(...)`.
- `groupMediaByDate` in `frontend/src/services/mediaService.js` groups items using local calendar dates (`getFullYear()`, `getMonth()`, `getDate()`).
- Because backend filtering uses UTC boundaries while frontend grouping uses local calendar dates, items near midnight in non-UTC timezones can appear under adjacent local dates compared to UTC date filters.

### Task 3 — Image Loading Fix
- `frontend/src/services/mediaService.js` implements `enqueueThumbnailFetch` with `MAX_CONCURRENT_THUMBNAIL_FETCHES = 3` and `thumbnailInFlight = new Map()` for in-flight request deduplication.
- `frontend/src/components/gallery/MediaThumbnail.jsx` revokes `objectUrl` via `URL.revokeObjectURL` in its `useEffect` cleanup.

### Task 4 & 5 — Automated Verification Results
- **Backend tests (`cd backend; node --test`):** 54/54 passed.
- **Backend lint (`cd backend; npm run lint`):** Passed (0 errors).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** 2/2 passed.
- **Frontend lint (`cd frontend; npm run lint`):** Passed (0 errors).
- **Frontend build (`cd frontend; npm run build`):** Passed (`vite build`, 133 modules transformed).


---

## Stage 10.5 Final Verification and Correction

### 1. Bulk Trash & Restore Request Contract
- `bulkTrashMedia(mediaIds)` and `bulkRestoreMedia(mediaIds)` in `frontend/src/services/mediaService.js` send `{ mediaIds }` (`string[]` of UUIDs from `useBulkSelection.selectedIds`) to `POST /api/media/bulk/trash` and `POST /api/media/bulk/restore`.
- `mediaMetadataController.js` reads `req.body?.mediaIds` and passes it to `bulkTrashUserMedia` / `bulkRestoreUserMedia`, which validate `UUID_REGEX` and ownership without weakening any checks.

### 2. Date Filter Timezone Policy
- **Policy:** Both gallery grouping (`groupMediaByDate`) and date filtering (`year`, `month`, `day` in `fetchMediaList` / `listUserMedia`) now use the **browser's local calendar date**.
- `frontend/src/services/mediaService.js` sends `tzOffsetMinutes` (`new Date().getTimezoneOffset()`) whenever `year` is specified.
- `backend/src/services/mediaMetadataService.js` validates `tzOffsetMinutes` (integer `-840..840`, defaulting to `0` for UTC) and shifts `Date.UTC(...)` start/end boundaries by `tzOffsetMinutes * 60_000` so midnight boundaries match the user's local calendar date without requiring new dependencies or database migrations.

### 3. Thumbnail Queue Test Discovery & Results
- Extracted `enqueueThumbnailFetch`, `MAX_CONCURRENT_THUMBNAIL_FETCHES`, and `deduplicateInFlight` into `frontend/src/utils/thumbnailQueue.js`.
- Added `frontend/tests/thumbnailQueue.test.js` (discovered and executed by `node --test tests/*.test.js`), verifying:
  - Maximum 3 concurrent active requests.
  - Queued requests continue after success.
  - Queued requests continue after failure without blocking.
  - Duplicate keys share a single in-flight request.

### 4. Final Automated Verification
- **Backend (`cd backend; node --test; npm run lint`):** 54/54 tests passed; ESLint 0 errors.
- **Frontend (`cd frontend; node --test tests/*.test.js; npm run lint; npm run build`):** 5/5 tests passed (`thumbnailQueue.test.js` + `uploadValidation.test.js`); ESLint 0 errors; `vite build` succeeded (134 modules transformed).
- **Limitations:** Manual browser verification was not performed in this session.
