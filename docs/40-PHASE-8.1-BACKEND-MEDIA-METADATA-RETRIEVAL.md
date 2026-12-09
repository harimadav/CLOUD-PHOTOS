# 40 — Phase 8.1: Backend Media Metadata Retrieval

- **Endpoints:** `GET /api/media` (cursor-paginated `created_at DESC, id DESC`, `limit` 1–100 default 50, optional `mediaType=photo|video`) and `GET /api/media/:id`.
- **Security:** Both routes require `authenticate` (`req.user.id`), filter `status = 'active'` and `user_id = req.user.id`, and use `serializeMediaItem()` so `telegram_channel_id`, `telegram_message_id`, and `telegram_file_id` are never returned.
- **Tests:** `npm run lint` and `node --test tests/media/mediaMetadata.test.js tests/upload/*.test.js` passed.
