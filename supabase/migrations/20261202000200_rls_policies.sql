-- Migration 2: Row Level Security (RLS) Policies

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_jobs ENABLE ROW LEVEL SECURITY;

-- PROFILES POLICIES
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- MEDIA POLICIES
-- Users can read their own media. Privileged inserts/deletes/Telegram refs are mediated by backend.
CREATE POLICY "media_select_own"
  ON public.media FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "media_insert_own"
  ON public.media FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "media_update_own"
  ON public.media FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "media_delete_own"
  ON public.media FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ALBUMS POLICIES
CREATE POLICY "albums_select_own"
  ON public.albums FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "albums_insert_own"
  ON public.albums FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "albums_update_own"
  ON public.albums FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "albums_delete_own"
  ON public.albums FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ALBUM_MEDIA POLICIES (validates ownership of BOTH album and media)
CREATE POLICY "album_media_select_own"
  ON public.album_media FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.albums a
      WHERE a.id = album_id AND a.user_id = auth.uid()
    )
  );

CREATE POLICY "album_media_insert_own"
  ON public.album_media FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.albums a
      WHERE a.id = album_id AND a.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.media m
      WHERE m.id = media_id AND m.user_id = auth.uid()
    )
  );

CREATE POLICY "album_media_delete_own"
  ON public.album_media FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.albums a
      WHERE a.id = album_id AND a.user_id = auth.uid()
    )
  );

-- UPLOAD_JOBS POLICIES
CREATE POLICY "upload_jobs_select_own"
  ON public.upload_jobs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);
