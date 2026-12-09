# Phase 10.2 — Backend Search API

## 1. Endpoint & Query Parameters
Extends `GET /api/media` (`parseListQuery` and `listUserMedia` in `backend/src/services/mediaMetadataService.js`, wired through `listMedia` in `backend/src/controllers/mediaMetadataController.js`):
- `search` (optional string): Trimmed; empty/whitespace-only treated as `null`; max length `100` (`400 INVALID_SEARCH_QUERY` if exceeded or non-string).
- Combined with existing `user_id = req.user.id`, `status` (defaults to `'active'`), `mediaType`, `favorite`, and cursor pagination.

## 2. Wildcard Escaping
`escapeLikePattern(value)` escapes `\`, `%`, and `_` (`value.replace(/[\\%_]/g, '\\$&')`) before passing `%${escaped}%` to Supabase `.ilike('file_name', pattern)`.

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS** (50/50 passed, 0 failed, exit code `0`), including 3 new tests in `backend/tests/media/search.test.js`.
- **Backend ESLint (`cd backend; npm run lint`):** **PASS** (0 errors, exit code `0`).
- **Database migration:** None required.

## 4. Stage 10.3 — Frontend Search Interface
- **Modified:**
  - `frontend/src/services/mediaService.js`: Added `search` parameter to `fetchMediaList()`.
  - `frontend/src/components/Header.jsx`: Added 350ms debounced navigation to `/search?q=...` (and `/photos` when cleared), updated placeholder to `"Search photos and videos"`.
  - `frontend/src/pages/SearchResultsPage.jsx`: Implemented authenticated filename search (`GET /api/media?search=...`), `All` / `Photos` / `Videos` filter chips, `AbortController` stale-request cancellation, `Load More` cursor pagination, `MediaThumbnail` grid, `MediaPreviewModal` (favorite + trash sync), and loading/error/empty states.
- **Verification:** Frontend tests `2/2` passed, ESLint `0` errors/warnings, production build passed (exit code `0`).
