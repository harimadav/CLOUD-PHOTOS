# Phase 8.4.5 — Telegram Shared Client, Photo Upload & Thumbnail Retrieval Recovery

## 1. Screenshot-Based Problem Description
- **Problem A (Thumbnail):** `GET /api/media/84485027-935c-4903-992b-587c7119ccc4/thumbnail` returned `HTTP 429 (Too Many Requests)` due to an active Telegram `FLOOD_WAIT` cooldown.
- **Problem B (Upload):** `POST /api/media/upload` returned `HTTP 502 (Bad Gateway)` with `"Please wait 1801 seconds before repeating the action. (caused by auth.ImportBotAuthorization)"`.

## 2. Exact Root Causes
1. **Repeated Bot Authorization in Upload Service:** `backend/src/integrations/telegram/telegramUploadService.js` still imported and called `createTelegramClient()` on every upload and disconnected it in `finally`, triggering `auth.ImportBotAuthorization` on every upload attempt.
2. **Unclassified `getClient()` Error & Missing `Retry-After`:** `uploadFileToTelegram()` called `const client = await getClient()` *outside* its `try/catch` block, so `FLOOD_WAIT` from `auth.ImportBotAuthorization` bypassed `classifyTelegramError()` and was returned as `HTTP 502` instead of `HTTP 429` with `Retry-After`.
3. **Active Telegram Cooldown:** Prior repeated bot logins triggered Telegram's `FLOOD_WAIT` (~1801s / ~2596s), blocking live Telegram calls until the cooldown expires.

## 3. Fixes Implemented
- **`backend/src/integrations/telegram/telegramUploadService.js`:**
  - Switched from `createTelegramClient()` to `getTelegramClient()` from `telegramClientManager.js` (so upload and retrieval share the exact same authenticated `TelegramClient` instance).
  - Moved `client = await getClient()` inside the `try/catch` block so `classifyTelegramError()` catches and classifies `FLOOD_WAIT` errors from `auth.ImportBotAuthorization`.
  - Recorded `FLOOD_WAIT` durations in `telegramClientManager.js` and short-circuited uploads during an active cooldown.
  - Removed per-upload `client.disconnect()` for the shared client (only disconnects if an injected test client is used).
- **`backend/src/controllers/mediaUploadController.js`:**
  - Added `res.setHeader('Retry-After', String(tgErr.retryAfterSeconds))` when `tgErr?.code === 'TELEGRAM_FLOOD_WAIT'`.

## 4. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS — locally tested** (28/28 passed, exit code 0).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS — locally tested** (2/2 passed, exit code 0).
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** **PASS — locally tested** (0 errors, exit code 0).
- **Live Telegram / HTTP / Browser verification:** **NOT VERIFIED** in this turn because Telegram's `FLOOD_WAIT` cooldown (1801s reported in screenshot) is active; per instructions, no live Telegram calls were made during cooldown.
