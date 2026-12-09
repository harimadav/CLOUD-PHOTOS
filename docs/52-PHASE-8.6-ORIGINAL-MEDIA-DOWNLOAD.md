# Phase 8.6 — Secure Original Photo & Video Download

## 1. Backend Endpoint (`GET /api/media/:id/download`)
- Reuses `downloadMedia` in `backend/src/controllers/mediaDeliveryController.js` and `fetchMediaBytesForUser` in `backend/src/services/mediaDeliveryService.js`.
- Enforces Supabase JWT authentication, UUID validation, `user_id` ownership, and `status = 'active'` filtering.
- Sets `Content-Type`, `Content-Length`, `Content-Disposition: attachment; filename="..."` (sanitized via `sanitizeFilenameForHeader`), `Cache-Control: private, no-store`, and `X-Content-Type-Options: nosniff`.
- Uses full-buffer delivery within the 50 MiB upload limit and bounded process-local concurrency (`MAX_CONCURRENT_DOWNLOADS = 3`).

## 2. Frontend Integration
- **`frontend/src/services/mediaService.js`:** Added `downloadOriginalMedia(mediaId, fallbackFilename, signal)` which fetches `/api/media/:id/download` with `Authorization: Bearer <token>`, extracts the filename from `Content-Disposition`, triggers a browser download via a temporary `<a download>` + `URL.createObjectURL(blob)`, revokes the Blob URL immediately, and surfaces `429 Retry-After` messages.
- **`frontend/src/components/gallery/MediaPreviewModal.jsx`:** Added a **Download** button with `downloading` duplicate-click protection and error banner display.

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS — locally tested** (28/28 passed, exit code 0).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS — locally tested** (2/2 passed, exit code 0).
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** **PASS — locally tested** (0 errors, 0 warnings, exit code 0).
- **Live browser download / SHA-256 verification:** **NOT VERIFIED** in this turn.
