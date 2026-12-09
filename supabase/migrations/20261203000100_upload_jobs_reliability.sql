-- Migration 5: Upload Jobs Reliability, Checksum, Compensation & Worker Locking
-- Prepared in Stage 7.4 (NOT EXECUTED automatically; requires user review & SQL Editor execution)

ALTER TABLE public.upload_jobs
  ADD COLUMN IF NOT EXISTS file_checksum TEXT,
  ADD COLUMN IF NOT EXISTS telegram_channel_id TEXT,
  ADD COLUMN IF NOT EXISTS telegram_message_id TEXT,
  ADD COLUMN IF NOT EXISTS locked_by TEXT,
  ADD COLUMN IF NOT EXISTS lock_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fencing_token BIGINT NOT NULL DEFAULT 0;

-- Safely drop any existing status CHECK constraint on public.upload_jobs regardless of auto-generated name
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.upload_jobs'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.upload_jobs DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE public.upload_jobs
  ADD CONSTRAINT upload_jobs_status_check
  CHECK (status IN (
    'pending',
    'uploading',
    'retrying',
    'media_pending',
    'completed',
    'failed',
    'compensation_pending',
    'compensation_failed'
  ));

CREATE INDEX IF NOT EXISTS idx_upload_jobs_recovery
  ON public.upload_jobs (status, lock_expires_at)
  WHERE status IN ('media_pending', 'compensation_pending');
