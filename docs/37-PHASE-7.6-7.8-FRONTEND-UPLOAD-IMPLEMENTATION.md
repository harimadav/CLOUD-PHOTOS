# 37 — Phase 7.6–7.8: Frontend Upload Interface, Progress & Retry

- **Created:** `frontend/src/services/uploadService.js` (`XMLHttpRequest` + `FormData` + `X-Idempotency-Key` + `validateUploadFile`), `frontend/src/components/upload/UploadModal.jsx` (drag-and-drop, per-file state, luminous progress bar, `"Storing in Cloud..."` state, cancel, retry).
- **Modified:** `GalleryToolbar.jsx` (enabled `Upload Photos & Videos`), `PhotosPage.jsx` (wired `UploadModal`).
- **Verification:** `npm run lint` and `npm run build` passed; live browser upload against Telegram deferred to Stage 7.9.
