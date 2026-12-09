# 35 — Phase 7.4: Upload Job Service & Migration

- **Migration Prepared (NOT EXECUTED):** `supabase/migrations/20261203000100_upload_jobs_reliability.sql` — adds `file_checksum`, `telegram_channel_id`, `telegram_message_id`, `locked_by`, `lock_expires_at`, `fencing_token`, updates `upload_jobs_status_check`, and adds `idx_upload_jobs_recovery`.
- **Service Created:** `backend/src/services/uploadJobService.js` (`createOrResumeJob`, `transitionJobStatus`, `persistTelegramReferences`, `createMediaRecord`, `markJobCompleted`, `markCompensationPending`).
- **Tests:** `npm run lint` and `node --test tests/upload/uploadJobService.test.js` passed with mocks.
