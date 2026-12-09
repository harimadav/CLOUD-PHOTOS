# Phase 8.4.1 — Thumbnail Rendering Debug & Fix

## 1. Observed Problem

After completing Stage 8.4 (Frontend Gallery Integration), the Photos page loaded media metadata and date headings from `GET /api/media`, but the uploaded PNG photo card rendered a grey placeholder with an image icon instead of the actual PNG thumbnail.

## 2. Root Cause

Running a read-only backend diagnostic against the active `media` record (`id: 84485027-935c-4903-992b-587c7119ccc4`, `mime_type: image/png`, `file_size: 84838`, `telegram_channel_id: '5906319314'`, `telegram_message_id: '4'`) revealed:

- `telegramUploadService.js` stores `resolvedChannelId = String(sentMsg.peerId?.channelId || entity?.id || channelId)` in `media.telegram_channel_id`, which strips the `-100` Bot API/MTProto channel prefix and saves the bare positive numeric ID (`'5906319314'`).
- `telegramMediaRetrievalService.js` passed `telegramChannelId` (`'5906319314'`) directly to `client.getEntity(telegramChannelId)`.
- `teleproto` interprets a positive numeric string without `-100` as a `PeerUser` instead of a `PeerChannel`, throwing:
  `Could not find the input entity for {"userId":"5906319314","className":"PeerUser"}.`
- `classifyRetrievalError()` mapped this to HTTP `502 TELEGRAM_DOWNLOAD_FAILED`.
- On the frontend, `fetchAuthenticatedThumbnailBlobUrl()` received HTTP 502, returned `null`, and `MediaThumbnail.jsx` set `failed = true`, rendering the grey placeholder.

## 3. Fix Implemented

In `backend/src/integrations/telegram/telegramMediaRetrievalService.js`, normalized bare positive numeric `telegramChannelId` values (`/^\d+$/`) by prepending `-100` before calling `client.getEntity(normalizedChannelId)`.

## 4. Verification

- **Live retrieval check:** `fetchMediaBytesForUser` against `media` record `84485027-935c-4903-992b-587c7119ccc4` succeeded and returned `84838` bytes (`image/png`).
- **Backend tests (`cd backend; node --test`):** 20/20 passed.
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** 2/2 passed.
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** Passed with 0 errors.
