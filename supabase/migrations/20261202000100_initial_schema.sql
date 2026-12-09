-- Migration 1: Initial PostgreSQL Schema for Telegram Photos Cloud
-- Tables: profiles, media, albums, album_media, upload_jobs

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. MEDIA
-- Note: telegram_channel_id and telegram_message_id are stored as TEXT
-- to avoid JavaScript safe-integer precision loss and accommodate MTProto references.
CREATE TABLE IF NOT EXISTS public.media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (char_length(trim(file_name)) > 0),
  media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video')),
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  file_extension TEXT,
  telegram_channel_id TEXT,
  telegram_message_id TEXT,
  telegram_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'trashed', 'deleting', 'deleted', 'failed')),
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  trashed_at TIMESTAMPTZ,
  purge_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. ALBUMS
CREATE TABLE IF NOT EXISTS public.albums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0 AND char_length(name) <= 120),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. ALBUM_MEDIA
CREATE TABLE IF NOT EXISTS public.album_media (
  album_id UUID NOT NULL REFERENCES public.albums(id) ON DELETE CASCADE,
  media_id UUID NOT NULL REFERENCES public.media(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, media_id)
);

-- 5. UPLOAD_JOBS
CREATE TABLE IF NOT EXISTS public.upload_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_id UUID REFERENCES public.media(id) ON DELETE SET NULL,
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploading', 'completed', 'failed', 'retrying')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (user_id, idempotency_key)
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_media_user_created ON public.media (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_user_type ON public.media (user_id, media_type);
CREATE INDEX IF NOT EXISTS idx_media_user_favorite ON public.media (user_id, is_favorite) WHERE is_favorite = true;
CREATE INDEX IF NOT EXISTS idx_media_user_status ON public.media (user_id, status);
CREATE INDEX IF NOT EXISTS idx_media_purge_at ON public.media (purge_at) WHERE status = 'trashed';
CREATE INDEX IF NOT EXISTS idx_media_file_name ON public.media (user_id, file_name);

CREATE INDEX IF NOT EXISTS idx_albums_user_id ON public.albums (user_id);
CREATE INDEX IF NOT EXISTS idx_album_media_media_id ON public.album_media (media_id);

CREATE INDEX IF NOT EXISTS idx_upload_jobs_user_id ON public.upload_jobs (user_id);
CREATE INDEX IF NOT EXISTS idx_upload_jobs_status ON public.upload_jobs (status);
