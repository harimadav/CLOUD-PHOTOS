# Phase 8.4.7 — Repeated Request & Cooldown Root Cause

## 1. Screenshot Evidence
- **Photos gallery:** `GET /api/media/8448.../thumbnail` returned `HTTP 429 (Too Many Requests)`.
- **Upload modal:** `POST /api/media/upload` returned `HTTP 429 (Too Many Requests)` with `"Telegram rate limit: wait 669s"`.

## 2. Root Causes
1. **Active Telegram `FLOOD_WAIT` Cooldown (`669s` remaining):** Prior repeated bot logins (`auth.ImportBotAuthorization`) triggered Telegram's server-side rate limit. Both upload and retrieval now share `telegramClientManager.js` and short-circuit with `HTTP 429` + `Retry-After` without hitting Telegram during the cooldown.
2. **Double-Click / Re-entry Guard on `UploadModal.jsx`:** `handleStartAll()` lacked a synchronous `startingRef` guard, meaning rapid double-clicks on "Upload Selected" before React re-rendered could start duplicate queue runs. Added `startingRef.current` guard in `UploadModal.jsx`.

## 3. Verification Results
- **Backend tests (`cd backend; node --test`):** **PASS — locally tested** (28/28 passed, exit code 0).
- **Frontend tests (`cd frontend; node --test tests/*.test.js`):** **PASS — locally tested** (2/2 passed, exit code 0).
- **Frontend lint & build (`cd frontend; npm run lint; npm run build`):** **PASS — locally tested** (0 errors, exit code 0).
- **Live Telegram / HTTP / Browser verification:** **NOT VERIFIED** in this turn because Telegram's `FLOOD_WAIT` cooldown (`669s`, ~11 minutes) is active.
