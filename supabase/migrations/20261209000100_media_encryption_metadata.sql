-- Phase 13 Stage 4: Additive encryption metadata columns for public.media
-- Preserves all existing rows (is_encrypted defaults to false) and existing RLS policies.

ALTER TABLE public.media
  ADD COLUMN IF NOT EXISTS is_encrypted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS wrapped_dek text,
  ADD COLUMN IF NOT EXISTS kek_version text,
  ADD COLUMN IF NOT EXISTS enc_format_version smallint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_encrypted_metadata_consistency_chk'
  ) THEN
    ALTER TABLE public.media
      ADD CONSTRAINT media_encrypted_metadata_consistency_chk
      CHECK (
        (is_encrypted = false)
        OR (
          is_encrypted = true
          AND wrapped_dek IS NOT NULL
          AND length(trim(wrapped_dek)) > 0
          AND kek_version IS NOT NULL
          AND length(trim(kek_version)) > 0
          AND enc_format_version = 1
        )
      );
  END IF;
END $$;
