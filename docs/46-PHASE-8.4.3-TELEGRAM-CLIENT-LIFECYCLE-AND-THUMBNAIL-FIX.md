# Phase 8.4.3 — Permanent Telegram Client Lifecycle, Rate-Limit Protection & Thumbnail Rendering Fix

## 1. Root Cause
`telegramClient.js` created a brand-new `TelegramClient` and called `client.start({ botAuthToken })` on every thumbnail/media retrieval request, then disconnected it in `finally`. Repeated bot authentications triggered Telegram's `FLOOD_WAIT_2596` (~43 minutes), causing `GET /api/media/:id/thumbnail` to return HTTP `429`. On the frontend, `fetchAuthenticatedThumbnailBlobUrl()` returned `null` for non-OK responses, so `MediaThumbnail.jsx` rendered the grey placeholder.

## 2. Architecture Changes
- **Shared Telegram Client Manager (`backend/src/integrations/telegram/telegramClientManager.js`):**
  - `initializeTelegramClient()` authenticates once at startup (`backend/server.js`) and deduplicates concurrent initialization calls via a shared Promise.
  - `getTelegramClient()` reuses the single authenticated client across requests.
  - `disconnectTelegramClient()` handles graceful shutdown on `SIGINT`/`SIGTERM`.
  - `recordFloodWait()` and `getRemainingFloodWaitSeconds()` track active `FLOOD_WAIT` cooldowns and short-circuit new Telegram calls until the cooldown expires.
  - `normalizeTelegramChannelId()` prepends `-100` only to bare positive numeric channel IDs.
- **Retrieval Service (`backend/src/integrations/telegram/telegramMediaRetrievalService.js`):**
  - Uses `getTelegramClient()` instead of creating/disconnecting a client per request.
  - Adds a bounded channel entity cache (`MAX_ENTITY_CACHE = 20`) with in-flight deduplication (`entityInFlight`).
  - Records `FLOOD_WAIT` durations in `telegramClientManager` and short-circuits during active cooldowns.
- **Bounded Thumbnail Cache (`backend/src/services/thumbnailCache.js` & `backend/src/controllers/mediaDeliveryController.js`):**
  - Keyed by `${userId}:${mediaId}` (owner-scoped).
  - Limits: `maxEntries = 100`, `maxBytes = 50 MiB`, `maxEntryBytes = 10 MiB`, `ttlMs = 10 minutes`, LRU eviction.
  - In-flight deduplication (`getOrFetch`) prevents simultaneous requests for the same thumbnail from triggering duplicate Telegram downloads.
  - Sets `Retry-After` header on `429 TELEGRAM_FLOOD_WAIT` responses.
- **Frontend (`frontend/src/services/mediaService.js` & `MediaThumbnail.jsx`):**
  - Uses `AbortController` per component lifecycle, revokes object URLs on cleanup, and does not retry `429` responses in a loop.

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** 28/28 passed (exit code 0).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** 2/2 passed (exit code 0).
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** Passed (exit code 0).
- **Live Telegram / Browser verification:** `NOT VERIFIED` in this turn because Telegram's `FLOOD_WAIT_2596` cooldown (~43 minutes) was active from prior repeated logins, and Chrome remote debugging (`DevToolsActivePort`) was not enabled.

## 4. Render & Windows Deployment Considerations
- The shared `TelegramClient` and `thumbnailCache` are process-local in-memory structures. On a single Render instance, they persist for the lifetime of the process and reset on restart. Multi-instance Render scaling would not share `thumbnailCache` or `FLOOD_WAIT` state across instances.
