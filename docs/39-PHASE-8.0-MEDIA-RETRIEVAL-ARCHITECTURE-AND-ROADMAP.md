# 39 — Phase 8.0: Media Retrieval Architecture & Implementation Roadmap

## Section 1 — Executive Summary
Phase 8 will connect the completed **CLOUD PHOTOS** upload pipeline (Phase 7) and UI (Phase 6.12) to a secure, owner-isolated media retrieval system. Authenticated users will list their own active media, view thumbnails/previews, play supported videos, and download original-quality files without ever exposing Telegram credentials or internal Telegram references to the browser.

## Section 2–4 — Existing Architecture, Code & Supabase Verification
- **Frontend:** `PhotosPage.jsx` (`GalleryToolbar` -> `DateGroup` -> `MediaGrid` -> `MediaThumbnail`), `MediaPreviewModal.jsx` (URL `?preview=<id>`), `apiClient.js` (JSON requests with Bearer JWT).
- **Backend:** `authenticate.js` (`supabaseAdmin.auth.getUser(token)` -> `req.user`), `ownershipService.js` (`assertRecordOwnership('media', id, req.user.id)`), `telegramClient.js` (`teleproto` v1.234.0).
- **Supabase `media` Table:** `id`, `user_id`, `file_name`, `media_type` (`photo`|`video`), `mime_type`, `file_size`, `file_extension`, `telegram_channel_id` (`TEXT`), `telegram_message_id` (`TEXT`), `telegram_file_id` (`TEXT`), `status` (`active` for gallery), `is_favorite`, `created_at`. Index `idx_media_user_created` on `(user_id, created_at DESC)` supports chronological pagination.

## Section 5 — Telegram Retrieval Capability (`teleproto` v1.234.0)
- **Verified (PoC):** `client.getEntity(channelId)` + `client.getMessages(entity, { ids: [Number(telegram_message_id)] })` + `client.downloadMedia(message)` returns a `Buffer` with byte-exact SHA-256 parity for a 4096-byte document.
- **Unverified / Limitations:** `downloadMedia()` buffers into memory by default; large-file (>50 MiB) streaming, HTTP `Range` video seeking, and concurrent `FLOOD_WAIT` behavior are **UNKNOWN / NOT VERIFIED** until Stage 8.2–8.3 testing.

## Section 6–7 — Media Retrieval Architecture & API Contract
All endpoints require `authenticate` (`Authorization: Bearer <jwt>`) and enforce `user_id = req.user.id`:
1. `GET /api/media`: Returns paginated active (`status = 'active'`) media metadata ordered by `created_at DESC` (cursor/page pagination, `limit <= 50`). Never returns `telegram_channel_id` or `telegram_message_id`.
2. `GET /api/media/:id`: Returns single sanitized media metadata (`403` if owned by another user, `404` if missing).
3. `GET /api/media/:id/content`: Fetches message from Telegram via `telegramRetrievalService.js` and streams/sends bytes with `Content-Type: mime_type`, `Cache-Control: private, max-age=300`.
4. `GET /api/media/:id/thumbnail`: Initially serves `/content` (or resized thumbnail if `sharp` is approved later) with `Cache-Control: private, max-age=300`.
5. `GET /api/media/:id/download`: Serves original bytes with `Content-Disposition: attachment; filename="<original_filename>"` and `Content-Type: mime_type`.

## Section 8–9 — Security, Performance & Reliability
- **Security:** `supabaseAdmin` bypasses RLS, so every query explicitly filters by `user_id = req.user.id` and `status = 'active'`. Private media uses `Cache-Control: private` (never `public`).
- **Performance:** Lazy loading in `MediaThumbnail.jsx` (`loading="lazy"`), paginated metadata (`limit=50`), and authenticated `blob:` URLs (or short-lived fetch) in the frontend.

## Section 10–12 — Frontend Integration, Testing & Dependencies
- **Frontend:** Connect `PhotosPage.jsx` to `GET /api/media`, load authenticated thumbnail/preview blobs via `apiClient` (revoking `URL.createObjectURL` on unmount), and wire `MediaPreviewModal.jsx` + `Download` button.
- **Dependencies:** No new packages required for Stage 8.1–8.3 (`teleproto` is already installed).

## Section 13 — Phase 8 Implementation Roadmap
- **Stage 8.1:** Backend media metadata listing (`GET /api/media`, `GET /api/media/:id`).
- **Stage 8.2:** Backend `telegramRetrievalService.js` (`getMessages` + `downloadMedia` + error classification).
- **Stage 8.3:** Secure delivery endpoints (`/content`, `/thumbnail`, `/download`).
- **Stage 8.4–8.6:** Frontend `PhotosPage`, `MediaPreviewModal`, and original download integration.
- **Stage 8.7–8.10:** Caching, cross-user security verification, integration testing, and closure.

## Section 14–16 — Risks, User Decisions & Readiness
- **No blocking user decisions** are required to begin Stage 8.1.
- **Readiness:** **READY** to begin **Stage 8.1 (Backend Media Metadata Retrieval)** upon your explicit approval.
