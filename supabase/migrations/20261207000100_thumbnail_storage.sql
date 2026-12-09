-- Migration 7: Additive Thumbnail Storage Metadata on public.media
-- Preserves all existing columns, RLS policies, and column-level privileges.

ALTER TABLE public.media
  ADD COLUMN IF NOT EXISTS thumbnail_path TEXT,
  ADD COLUMN IF NOT EXISTS thumbnail_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (thumbnail_status IN ('pending', 'ready', 'failed', 'skipped')),
  ADD COLUMN IF NOT EXISTS thumbnail_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_media_thumbnail_status
  ON public.media (user_id, thumbnail_status)
  WHERE status = 'active';
