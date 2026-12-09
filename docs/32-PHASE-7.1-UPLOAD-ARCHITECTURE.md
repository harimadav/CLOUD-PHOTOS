# 32 — Phase 7.1: Media Upload Architecture & Implementation Specification

## 1. Scope & Approved Decisions
- **Max File Size:** `50 MB` (`52,428,800` bytes = `50 * 1024 * 1024` bytes, MiB convention; explicitly documented in API contract) per individual file.
- **Multipart Handling:** `multer` (to be installed in Stage 7.2) using disk storage in `backend/tmp-uploads/` (excluded from Git via `.gitignore`).
- **Duplicate-Request & Interrupted-Upload Protection:** Required via `upload_jobs` `(user_id, idempotency_key)` and recovery/cleanup.

## 2. Upload API Contract (`POST /api/media/upload`)
- **Method & Route:** `POST /api/media/upload` (one file per HTTP request for independent progress, retry, and idempotency).
- **Auth:** `Authorization: Bearer <supabase_jwt>` (`authenticate` middleware runs **before** `multer` writes to disk).
- **Headers:** `X-Idempotency-Key: <uuid-v4>` (required).
- **Multipart Field:** `file` (maxCount: 1, maxSize: `52428800` bytes).
- **Allowed Formats (Pending Final Approval):**
  - Photos: `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/heic`, `image/heif`
  - Videos: `video/mp4`, `video/webm`, `video/quicktime`
- **Success (`201 Created` / `200 OK` on idempotent replay):** `{ success: true, data: { media, job } }`.
- **Errors:** `400` (validation/size/MIME), `401` (auth), `409` (job currently `uploading` or key reused for different file), `429` (`FLOOD_WAIT`), `502` (Telegram/DB failure).

## 3. Multer & Temporary File Architecture
- **Disk Storage (`backend/tmp-uploads/`):** Chosen over memory storage to avoid 50 MB RAM spikes per concurrent upload on Render.
- **Auth-First Order:** `authenticate` -> `multer` -> `uploadValidator` -> `uploadController`.
- **Cleanup:** `finally` block unlinks temp file on success, error, or `req.on('close')` client disconnect; startup/periodic sweep removes stale temp files (>1 hour old).

## 4. Idempotency & Interrupted-Upload Recovery
- **Unique Constraint:** `upload_jobs(user_id, idempotency_key)` prevents concurrent duplicate inserts (`23505` unique violation -> fetch existing job).
- **Scenarios:**
  - `completed`: Return existing `media` + `job` (`200 OK`) without re-uploading.
  - `uploading`: Return `409 Conflict` (`UPLOAD_IN_PROGRESS`).
  - `failed`: Allow retry with same key (increment `retry_count`, transition `failed -> retrying -> uploading`) or new key.
- **Telegram/DB Non-Atomicity:**
  - If Telegram upload succeeds but DB `media` insert fails, attempt `client.deleteMessages(channel, [msgId], { revoke: true })` compensation and mark `upload_jobs` `failed`.
  - If process crashes mid-`uploading`, a periodic/cron recovery sweep marks stale `uploading` jobs (>15 min) as `failed` so clients can safely retry.
- **Optional Future Migration (Pending Approval):** Adding `file_checksum TEXT` to `upload_jobs` would allow detecting same-key/different-file reuse; not required to begin Stage 7.2.

## 5. Frontend Truthful Progress Architecture
- Use `XMLHttpRequest` (or `fetch` + `ReadableStream`) in a dedicated `uploadService.js` to track real **browser-to-backend** upload bytes (`0%–90%` or Stage 1), then display `"Storing in Cloud..."` while the backend completes the Telegram MTProto transfer + Supabase metadata insert, and only mark `100%` / show success toast after `201 Created` is received.

## 6. Sequential Implementation Roadmap (Stages 7.2–7.11)
- **7.2:** Install `multer`, create `backend/tmp-uploads/` (`.gitignore`), and `uploadValidator.js`.
- **7.3:** Create `telegramUploadService.js` (`forceDocument: true`, `FLOOD_WAIT` handling).
- **7.4:** Create `uploadJobService.js` (idempotency, state transitions, compensation).
- **7.5:** Implement `POST /api/media/upload` route & controller.
- **7.6–7.8:** Frontend `UploadModal.jsx`, `uploadService.js`, luminous progress bar, retry/cancel.
- **7.9–7.11:** Multi-user isolation tests, SHA-256 integrity verification, and documentation.

---

## 7. Reliability Corrections — Stage 7.1.1

### 7.1 Correction A — Interrupted-Upload Recovery Lifecycle
1. **Upload never started (`pending`):** Safe for user retry.
2. **Telegram upload definitely failed (`failed`):** Safe for user retry (`retry_count + 1`).
3. **Telegram upload outcome unknown (`uploading` stale > 15 min without `telegram_message_id`):** Transition to `failed` with `error_message = 'Upload interrupted; outcome unknown'`. Do **not** auto-retry; user may manually retry with a new or same key.
4. **Telegram upload succeeded & `telegram_message_id` persisted on `upload_jobs` (`uploading` -> `media_pending` or `completed`):** Recovery worker can insert `media` without re-uploading to Telegram.
5. **Media metadata insertion failed after Telegram success:** Transition `upload_jobs` to `compensation_pending` and record `telegram_channel_id` + `telegram_message_id`.
6. **Telegram compensation pending/failed:** Recovery worker retries `deleteMessages(..., { revoke: true })` (respecting `FLOOD_WAIT`), up to `max_retries = 5`, then marks `compensation_failed` for manual intervention.

### 7.2 Correction B — File Fingerprint (SHA-256) & Idempotency
- Server calculates SHA-256 of the temp file in `backend/tmp-uploads/` immediately after `multer` finishes, before Telegram upload.
- Persist `file_checksum TEXT` on `upload_jobs`.
- On retry with the same `idempotency_key`:
  - If `existing.file_checksum && existing.file_checksum !== incomingSha256`, reject with `409 Conflict` (`IDEMPOTENCY_KEY_CONFLICT`).
  - If `existing.file_checksum` is `null` (legacy/interrupted before hash), allow retry only if `status === 'failed'`.

### 7.3 Correction C & E — Proposed Database Migration (`20261203000100_upload_jobs_reliability.sql` — NOT EXECUTED)
To support SHA-256 fingerprinting, durable compensation, and atomic recovery worker locking:
```sql
ALTER TABLE public.upload_jobs
  ADD COLUMN IF NOT EXISTS file_checksum TEXT,
  ADD COLUMN IF NOT EXISTS telegram_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS telegram_message_id TEXT,
  ADD COLUMN IF NOT EXISTS locked_by TEXT,
  ADD COLUMN IF NOT EXISTS lock_expires_at TIMESTAMPTZ;

-- Expand status CHECK constraint to include 'compensation_pending' and 'compensation_failed'
-- Recovery worker claims jobs atomically via:
-- UPDATE upload_jobs SET locked_by = $workerId, lock_expires_at = now() + interval '5 minutes'
-- WHERE id = (SELECT id FROM upload_jobs WHERE status IN ('uploading', 'compensation_pending')
--   AND (lock_expires_at IS NULL OR lock_expires_at < now()) LIMIT 1 FOR UPDATE SKIP LOCKED);
```

### 7.4 Correction D — Temporary-File Ownership & Cleanup
- Temp files are named `<jobId>-<uuid>.tmp` in `backend/tmp-uploads/` and owned by the active request/job.
- Active uploads are protected by checking `upload_jobs.status = 'uploading'` (or an in-memory `activeTempFiles` Set) before any startup/periodic sweep deletes files older than 1 hour.

---

## 8. Final Consistency and Crash-Recovery Corrections — Stage 7.1.2

*(Authoritative specification; supersedes any conflicting statements in Sections 3–7.)*

### 8.1 Telegram Success Before DB Persistence (Correlation Limitation)
- **Limitation:** Because Telegram Bot MTProto `sendFile` + `getMessages` channel history search for arbitrary captions is **NOT VERIFIED** and cannot guarantee atomic exactly-once delivery, a crash between Telegram accepting a message and the backend persisting `telegram_message_id` leaves the job in `uploading` with `telegram_message_id IS NULL` (unknown outcome).
- **Mandatory Safety Rule:** A stale `uploading` job with `telegram_message_id IS NULL` transitions to `failed` (`error_message = 'Upload interrupted; Telegram outcome unknown'`) and **must never be blindly re-uploaded** with the same `idempotency_key` (`409 Conflict` `UNKNOWN_OUTCOME_RETRY_BLOCKED`). The user must initiate a fresh upload with a new `idempotency_key` if they still want to upload the file.

### 8.2 Final Idempotency & Checksum Rules
- `completed`: Return `200 OK` with existing `media` + `job`.
- `uploading` / `retrying` / `media_pending`: Return `409 Conflict` (`UPLOAD_IN_PROGRESS`).
- `compensation_pending` / `compensation_failed`: Return `409 Conflict` (`COMPENSATION_ACTIVE`).
- `failed` with `file_checksum IS NULL` or `telegram_message_id IS NULL`: Reject same-key retry (`409 Conflict`); require a new `idempotency_key`.
- `failed` with `file_checksum === incomingSha256` and `telegram_message_id IS NULL` (confirmed pre-Telegram failure): Allow retry (`failed -> retrying -> uploading`, `retry_count + 1`).
- Any status with `file_checksum !== incomingSha256`: Reject with `409 Conflict` (`IDEMPOTENCY_KEY_CONFLICT`).

### 8.3 Temporary-File Creation & Job Ownership
- Middleware order: `authenticate` -> `assignTempUploadId` (generates server UUID `req.tempUploadId`) -> `multer` (writes `backend/tmp-uploads/<tempUploadId>.tmp`, never using client filename) -> `uploadValidator` (computes SHA-256) -> `uploadController` (creates/claims `upload_jobs` row).
- Cleanup: `finally` unlinks `<tempUploadId>.tmp`. Startup/periodic sweep deletes `.tmp` files older than 1 hour (Render ephemeral disk is per-instance).

### 8.4 Complete `upload_jobs` State Machine & Proposed Migration (`20261203000100_upload_jobs_reliability.sql` — NOT EXECUTED)
- **States:** `pending`, `uploading`, `retrying`, `media_pending` (Telegram succeeded & `telegram_message_id` persisted, DB `media` insert pending), `completed` (terminal), `failed` (terminal for unknown-outcome or max retries), `compensation_pending`, `compensation_failed` (terminal, manual intervention).
- **Proposed Migration:** Drops and recreates `upload_jobs_status_check` to include `media_pending`, `compensation_pending`, `compensation_failed`, and adds `file_checksum TEXT`, `telegram_channel_id TEXT`, `telegram_message_id TEXT`, `locked_by TEXT`, `lock_expires_at TIMESTAMPTZ`, `fencing_token BIGINT NOT NULL DEFAULT 0`.

### 8.5 Recovery Worker Transaction & Fencing
- Worker claims 1 job atomically in a PostgreSQL transaction using `SELECT id FROM upload_jobs WHERE status IN ('media_pending', 'compensation_pending') AND (lock_expires_at IS NULL OR lock_expires_at < now()) LIMIT 1 FOR UPDATE SKIP LOCKED`, incrementing `fencing_token = fencing_token + 1` and setting `locked_by` + `lock_expires_at = now() + interval '5 minutes'`.
- All subsequent updates include `WHERE id = $id AND fencing_token = $token` so a stale worker whose lease expired cannot overwrite a newer worker's progress.

