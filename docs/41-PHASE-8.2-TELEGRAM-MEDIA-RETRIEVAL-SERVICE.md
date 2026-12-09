# 41 — Phase 8.2: Telegram Media Retrieval Service

- **Created:** `backend/src/integrations/telegram/telegramMediaRetrievalService.js`, `backend/tests/media/telegramMediaRetrievalService.test.js`.
- **Methods Used (`teleproto` v1.234.0):** `client.getEntity(channelId)` -> `client.getMessages(entity, { ids: [numericMsgId] })` -> `client.downloadMedia(message)`.
- **Buffering & Integrity:** `downloadMedia()` returns a `Buffer` in memory (up to 50 MiB per file); `retrieveMediaFromTelegram()` verifies `buffer.length > 0` and `buffer.length === expectedFileSize` (`MEDIA_SIZE_MISMATCH`).
- **Tests:** `npm run lint` and `telegramMediaRetrievalService.test.js` (`3/3` mocked tests) passed; no live Telegram operations performed.
