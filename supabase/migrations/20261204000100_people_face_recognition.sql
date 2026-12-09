-- Migration 6: People Face Detection, Recognition, Consent & Worker Queue
-- Implements Phase 11.5 approved database & security architecture.
-- Preserves Migration 4 profile column privileges and existing core tables.

-- 1. PROFILES OPT-IN COLUMNS (authenticated UPDATE remains restricted to display_name, avatar_url)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS people_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS people_consent_at TIMESTAMPTZ;

-- 2. PREREQUISITE COMPOSITE UNIQUE CONSTRAINT ON MEDIA
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_media_id_user'
  ) THEN
    ALTER TABLE public.media ADD CONSTRAINT uq_media_id_user UNIQUE (id, user_id);
  END IF;
END $$;

-- 3. VALIDATION & HELPER FUNCTIONS
CREATE OR REPLACE FUNCTION public.is_valid_l2_embedding(vec REAL[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT array_ndims(vec) = 1
    AND cardinality(vec) = 128
    AND NOT EXISTS (
      SELECT 1 FROM unnest(vec) AS t(val)
      WHERE t.val IS NULL
         OR t.val = 'NaN'::real
         OR t.val = 'Infinity'::real
         OR t.val = '-Infinity'::real
    )
    AND abs(
      (SELECT sqrt(sum(t.val::double precision * t.val::double precision))
       FROM unnest(vec) AS t(val)) - 1.0
    ) < 0.01;
$$;

CREATE OR REPLACE FUNCTION public.is_valid_bbox(b JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  v_x1 NUMERIC;
  v_y1 NUMERIC;
  v_x2 NUMERIC;
  v_y2 NUMERIC;
BEGIN
  IF jsonb_typeof(b) <> 'object' THEN RETURN FALSE; END IF;
  IF NOT (b ?& array['x1', 'y1', 'x2', 'y2']) THEN RETURN FALSE; END IF;
  IF jsonb_typeof(b->'x1') <> 'number'
     OR jsonb_typeof(b->'y1') <> 'number'
     OR jsonb_typeof(b->'x2') <> 'number'
     OR jsonb_typeof(b->'y2') <> 'number' THEN
    RETURN FALSE;
  END IF;

  v_x1 := (b->>'x1')::numeric;
  v_y1 := (b->>'y1')::numeric;
  v_x2 := (b->>'x2')::numeric;
  v_y2 := (b->>'y2')::numeric;

  RETURN v_x1 >= 0.0 AND v_y1 >= 0.0
     AND v_x2 <= 1.0 AND v_y2 <= 1.0
     AND v_x2 > v_x1 AND v_y2 > v_y1;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_bbox_iou(a JSONB, b JSONB)
RETURNS DOUBLE PRECISION
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  WITH coords AS (
    SELECT
      (a->>'x1')::double precision AS ax1, (a->>'y1')::double precision AS ay1,
      (a->>'x2')::double precision AS ax2, (a->>'y2')::double precision AS ay2,
      (b->>'x1')::double precision AS bx1, (b->>'y1')::double precision AS by1,
      (b->>'x2')::double precision AS bx2, (b->>'y2')::double precision AS by2
  ),
  inter AS (
    SELECT
      GREATEST(0.0, LEAST(ax2, bx2) - GREATEST(ax1, bx1)) *
      GREATEST(0.0, LEAST(ay2, by2) - GREATEST(ay1, by1)) AS inter_area,
      (ax2 - ax1) * (ay2 - ay1) AS area_a,
      (bx2 - bx1) * (by2 - by1) AS area_b
    FROM coords
  )
  SELECT CASE
    WHEN (area_a + area_b - inter_area) <= 0.0 THEN 0.0
    ELSE inter_area / (area_a + area_b - inter_area)
  END
  FROM inter;
$$;

-- 4. PEOPLE TABLE
CREATE TABLE IF NOT EXISTS public.people (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT CHECK (name IS NULL OR char_length(trim(name)) BETWEEN 1 AND 120),
  representative_face_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_people_id_user UNIQUE (id, user_id)
);

-- 5. FACES TABLE
CREATE TABLE IF NOT EXISTS public.faces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_id UUID NOT NULL,
  person_id UUID,
  bbox JSONB NOT NULL,
  embedding REAL[] NOT NULL,
  confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
  model_version TEXT NOT NULL,
  is_stale BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_faces_id_user UNIQUE (id, user_id),
  CONSTRAINT fk_faces_media_owner FOREIGN KEY (media_id, user_id)
    REFERENCES public.media(id, user_id) ON DELETE CASCADE,
  CONSTRAINT fk_faces_person_owner FOREIGN KEY (person_id, user_id)
    REFERENCES public.people(id, user_id) ON DELETE SET NULL (person_id),
  CONSTRAINT chk_faces_embedding CHECK (public.is_valid_l2_embedding(embedding)),
  CONSTRAINT chk_faces_bbox CHECK (public.is_valid_bbox(bbox))
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_people_rep_face_owner'
  ) THEN
    ALTER TABLE public.people
      ADD CONSTRAINT fk_people_rep_face_owner
      FOREIGN KEY (representative_face_id, user_id)
      REFERENCES public.faces(id, user_id)
      ON DELETE SET NULL (representative_face_id);
  END IF;
END $$;

-- 6. FACE PROCESSING JOBS TABLE
CREATE TABLE IF NOT EXISTS public.face_processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_id UUID NOT NULL,
  model_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  fencing_token BIGINT NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  heartbeat_at TIMESTAMPTZ,
  next_retry_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_face_jobs_media_model UNIQUE (media_id, model_version),
  CONSTRAINT fk_jobs_media_owner FOREIGN KEY (media_id, user_id)
    REFERENCES public.media(id, user_id) ON DELETE CASCADE,
  CONSTRAINT chk_jobs_lock_consistency CHECK (
    (status = 'processing' AND locked_by IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status <> 'processing' AND locked_by IS NULL AND lease_expires_at IS NULL)
  )
);

-- 7. INDEXES
CREATE INDEX IF NOT EXISTS idx_people_user_updated ON public.people (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_faces_user_person ON public.faces (user_id, person_id) WHERE is_stale = false;
CREATE INDEX IF NOT EXISTS idx_faces_user_media ON public.faces (user_id, media_id);
CREATE INDEX IF NOT EXISTS idx_face_jobs_claim ON public.face_processing_jobs (status, next_retry_at, created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_face_jobs_expired ON public.face_processing_jobs (lease_expires_at) WHERE status = 'processing';
CREATE INDEX IF NOT EXISTS idx_face_jobs_user_status ON public.face_processing_jobs (user_id, status);

-- 8. ROW LEVEL SECURITY & EFFECTIVE PRIVILEGES
ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_processing_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "people_select_own" ON public.people FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "people_insert_own" ON public.people FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "people_update_own" ON public.people FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "people_delete_own" ON public.people FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "faces_select_own" ON public.faces FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "faces_update_own" ON public.faces FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "faces_delete_own" ON public.faces FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "face_jobs_select_own" ON public.face_processing_jobs FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- Never expose raw biometric embeddings to authenticated/anon/PUBLIC
REVOKE ALL ON public.faces FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, media_id, person_id, bbox, confidence, model_version, is_stale, created_at, updated_at)
  ON public.faces TO authenticated;
GRANT UPDATE (person_id) ON public.faces TO authenticated;
GRANT DELETE ON public.faces TO authenticated;

-- 9. WORKER QUEUE & CONSENT RPCS
CREATE OR REPLACE FUNCTION public.recover_expired_face_jobs()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INTEGER := 0;
  v_temp INTEGER := 0;
BEGIN
  UPDATE public.face_processing_jobs j
  SET status = 'skipped',
      locked_by = NULL,
      locked_at = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      last_error = 'Skipped during recovery: consent disabled or media inactive',
      updated_at = clock_timestamp()
  FROM public.profiles p, public.media m
  WHERE j.user_id = p.id
    AND j.media_id = m.id
    AND j.status = 'processing'
    AND j.lease_expires_at <= clock_timestamp()
    AND (p.people_enabled IS NOT TRUE OR m.status <> 'active');
  GET DIAGNOSTICS v_temp = ROW_COUNT;
  v_count := v_count + v_temp;

  UPDATE public.face_processing_jobs
  SET status = 'failed',
      locked_by = NULL,
      locked_at = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      completed_at = clock_timestamp(),
      last_error = COALESCE(last_error, 'Lease expired after max_attempts'),
      updated_at = clock_timestamp()
  WHERE status = 'processing'
    AND lease_expires_at <= clock_timestamp()
    AND attempts >= max_attempts;
  GET DIAGNOSTICS v_temp = ROW_COUNT;
  v_count := v_count + v_temp;

  UPDATE public.face_processing_jobs
  SET status = 'pending',
      locked_by = NULL,
      locked_at = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      next_retry_at = clock_timestamp() + interval '1 minute',
      updated_at = clock_timestamp()
  WHERE status = 'processing'
    AND lease_expires_at <= clock_timestamp()
    AND attempts < max_attempts;
  GET DIAGNOSTICS v_temp = ROW_COUNT;
  RETURN v_count + v_temp;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_face_jobs(p_worker_id TEXT, p_limit INTEGER DEFAULT 5)
RETURNS SETOF public.face_processing_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.recover_expired_face_jobs();

  RETURN QUERY
  WITH claimed AS (
    SELECT j.id
    FROM public.face_processing_jobs j
    JOIN public.profiles p ON p.id = j.user_id
    JOIN public.media m ON m.id = j.media_id
    WHERE j.status = 'pending'
      AND (j.next_retry_at IS NULL OR j.next_retry_at <= clock_timestamp())
      AND p.people_enabled = true
      AND m.status = 'active'
    ORDER BY j.created_at ASC
    FOR UPDATE OF j SKIP LOCKED
    LIMIT GREATEST(1, LEAST(p_limit, 20))
  )
  UPDATE public.face_processing_jobs j
  SET status = 'processing',
      fencing_token = j.fencing_token + 1,
      locked_by = p_worker_id,
      locked_at = clock_timestamp(),
      lease_expires_at = clock_timestamp() + interval '5 minutes',
      heartbeat_at = clock_timestamp(),
      started_at = COALESCE(j.started_at, clock_timestamp()),
      attempts = j.attempts + 1,
      updated_at = clock_timestamp()
  FROM claimed
  WHERE j.id = claimed.id
  RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.renew_face_job_lease(p_job_id UUID, p_fencing_token BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.face_processing_jobs
  SET heartbeat_at = clock_timestamp(),
      lease_expires_at = clock_timestamp() + interval '5 minutes',
      updated_at = clock_timestamp()
  WHERE id = p_job_id
    AND fencing_token = p_fencing_token
    AND status = 'processing'
    AND lease_expires_at > clock_timestamp();
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_face_job(p_job_id UUID, p_fencing_token BIGINT, p_error TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempts INTEGER;
  v_max INTEGER;
BEGIN
  SELECT attempts, max_attempts INTO v_attempts, v_max
  FROM public.face_processing_jobs
  WHERE id = p_job_id
    AND fencing_token = p_fencing_token
    AND status = 'processing'
    AND lease_expires_at > clock_timestamp()
  FOR UPDATE;

  IF NOT FOUND THEN RETURN FALSE; END IF;

  IF v_attempts >= v_max THEN
    UPDATE public.face_processing_jobs
    SET status = 'failed',
        locked_by = NULL,
        locked_at = NULL,
        lease_expires_at = NULL,
        heartbeat_at = NULL,
        completed_at = clock_timestamp(),
        last_error = left(p_error, 1000),
        updated_at = clock_timestamp()
    WHERE id = p_job_id;
  ELSE
    UPDATE public.face_processing_jobs
    SET status = 'pending',
        locked_by = NULL,
        locked_at = NULL,
        lease_expires_at = NULL,
        heartbeat_at = NULL,
        next_retry_at = clock_timestamp() + (v_attempts * interval '2 minutes'),
        last_error = left(p_error, 1000),
        updated_at = clock_timestamp()
    WHERE id = p_job_id;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.persist_face_results(
  p_job_id UUID,
  p_fencing_token BIGINT,
  p_faces JSONB
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_media_id UUID;
  v_model TEXT;
  v_people_enabled BOOLEAN;
  v_job RECORD;
  v_media_status TEXT;
  v_cand RECORD;
  v_matched_existing UUID[] := ARRAY[]::UUID[];
  v_matched_new INTEGER[] := ARRAY[]::INTEGER[];
  v_det JSONB;
  v_idx INTEGER;
  v_emb REAL[];
BEGIN
  SELECT user_id, media_id, model_version INTO v_user_id, v_media_id, v_model
  FROM public.face_processing_jobs WHERE id = p_job_id;
  IF NOT FOUND THEN RETURN 'JOB_NOT_FOUND'; END IF;

  -- Lock order: profiles -> face_processing_jobs -> media
  SELECT people_enabled INTO v_people_enabled
  FROM public.profiles WHERE id = v_user_id FOR UPDATE;
  IF NOT FOUND OR v_people_enabled IS NOT TRUE THEN
    UPDATE public.face_processing_jobs
    SET status = 'skipped', locked_by = NULL, locked_at = NULL,
        lease_expires_at = NULL, heartbeat_at = NULL, updated_at = clock_timestamp()
    WHERE id = p_job_id AND fencing_token = p_fencing_token AND status = 'processing';
    RETURN 'SKIPPED_CONSENT_DISABLED';
  END IF;

  SELECT * INTO v_job FROM public.face_processing_jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.fencing_token <> p_fencing_token
     OR v_job.status <> 'processing'
     OR v_job.lease_expires_at IS NULL
     OR v_job.lease_expires_at <= clock_timestamp() THEN
    RETURN 'LEASE_LOST_OR_EXPIRED';
  END IF;

  SELECT status INTO v_media_status FROM public.media WHERE id = v_media_id FOR UPDATE;
  IF NOT FOUND OR v_media_status <> 'active' THEN
    UPDATE public.face_processing_jobs
    SET status = 'skipped', locked_by = NULL, locked_at = NULL,
        lease_expires_at = NULL, heartbeat_at = NULL, updated_at = clock_timestamp()
    WHERE id = p_job_id;
    RETURN 'SKIPPED_MEDIA_INACTIVE';
  END IF;

  -- Deterministic 1:1 IoU reconciliation
  FOR v_cand IN
    WITH new_dets AS (
      SELECT (row_number() OVER () - 1)::integer AS idx,
             elem->'bbox' AS bbox,
             (elem->>'confidence')::real AS confidence,
             ARRAY(SELECT jsonb_array_elements_text(elem->'embedding')::real) AS embedding
      FROM jsonb_array_elements(COALESCE(p_faces, '[]'::jsonb)) AS elem
    ),
    existing_faces AS (
      SELECT id, bbox
      FROM public.faces
      WHERE media_id = v_media_id AND model_version = v_model
    )
    SELECT e.id AS existing_id,
           n.idx AS new_idx,
           n.bbox AS new_bbox,
           n.confidence AS new_conf,
           n.embedding AS new_emb,
           public.compute_bbox_iou(e.bbox, n.bbox) AS iou
    FROM existing_faces e
    CROSS JOIN new_dets n
    WHERE public.compute_bbox_iou(e.bbox, n.bbox) >= 0.50
    ORDER BY iou DESC, e.id ASC, n.idx ASC
  LOOP
    IF NOT (v_cand.existing_id = ANY(v_matched_existing))
       AND NOT (v_cand.new_idx = ANY(v_matched_new)) THEN
      UPDATE public.faces
      SET bbox = v_cand.new_bbox,
          embedding = v_cand.new_emb,
          confidence = v_cand.new_conf,
          is_stale = false,
          updated_at = clock_timestamp()
      WHERE id = v_cand.existing_id;

      v_matched_existing := array_append(v_matched_existing, v_cand.existing_id);
      v_matched_new := array_append(v_matched_new, v_cand.new_idx);
    END IF;
  END LOOP;

  -- Unmatched existing faces: delete unassigned, mark manually assigned as is_stale = true
  DELETE FROM public.faces
  WHERE media_id = v_media_id
    AND model_version = v_model
    AND person_id IS NULL
    AND NOT (id = ANY(v_matched_existing));

  UPDATE public.faces
  SET is_stale = true, updated_at = clock_timestamp()
  WHERE media_id = v_media_id
    AND model_version = v_model
    AND person_id IS NOT NULL
    AND NOT (id = ANY(v_matched_existing));

  -- Insert unmatched new detections
  v_idx := 0;
  FOR v_det IN SELECT * FROM jsonb_array_elements(COALESCE(p_faces, '[]'::jsonb))
  LOOP
    IF NOT (v_idx = ANY(v_matched_new)) THEN
      v_emb := ARRAY(SELECT jsonb_array_elements_text(v_det->'embedding')::real);
      INSERT INTO public.faces (user_id, media_id, person_id, bbox, embedding, confidence, model_version, is_stale)
      VALUES (v_user_id, v_media_id, NULL, v_det->'bbox', v_emb, (v_det->>'confidence')::real, v_model, false);
    END IF;
    v_idx := v_idx + 1;
  END LOOP;

  UPDATE public.face_processing_jobs
  SET status = 'completed',
      locked_by = NULL,
      locked_at = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      completed_at = clock_timestamp(),
      updated_at = clock_timestamp()
  WHERE id = p_job_id;

  RETURN 'COMPLETED';
END;
$$;

CREATE OR REPLACE FUNCTION public.enable_people_consent(p_user_id UUID DEFAULT NULL)
RETURNS TABLE(people_enabled BOOLEAN, people_consent_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_uid UUID;
BEGIN
  IF v_auth_uid IS NOT NULL THEN
    IF p_user_id IS NOT NULL AND p_user_id <> v_auth_uid THEN
      RAISE EXCEPTION 'Forbidden: cannot modify consent for another user';
    END IF;
    v_uid := v_auth_uid;
  ELSE
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'p_user_id is required for service_role calls';
    END IF;
    v_uid := p_user_id;
  END IF;

  RETURN QUERY
  UPDATE public.profiles p
  SET people_enabled = true,
      people_consent_at = COALESCE(p.people_consent_at, clock_timestamp()),
      updated_at = clock_timestamp()
  WHERE p.id = v_uid
  RETURNING p.people_enabled, p.people_consent_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for user %', v_uid;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_people_consent(p_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_uid UUID;
BEGIN
  IF v_auth_uid IS NOT NULL THEN
    IF p_user_id IS NOT NULL AND p_user_id <> v_auth_uid THEN
      RAISE EXCEPTION 'Forbidden: cannot modify consent for another user';
    END IF;
    v_uid := v_auth_uid;
  ELSE
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION 'p_user_id is required for service_role calls';
    END IF;
    v_uid := p_user_id;
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found for user %', v_uid;
  END IF;

  UPDATE public.profiles
  SET people_enabled = false, people_consent_at = NULL, updated_at = clock_timestamp()
  WHERE id = v_uid;

  UPDATE public.face_processing_jobs
  SET status = 'skipped',
      locked_by = NULL,
      locked_at = NULL,
      lease_expires_at = NULL,
      heartbeat_at = NULL,
      updated_at = clock_timestamp()
  WHERE user_id = v_uid AND status IN ('pending', 'processing');

  DELETE FROM public.faces WHERE user_id = v_uid;
  DELETE FROM public.people WHERE user_id = v_uid;
  RETURN TRUE;
END;
$$;

-- 10. FUNCTION EXECUTE GRANTS
REVOKE ALL ON FUNCTION public.recover_expired_face_jobs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_face_jobs(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.renew_face_job_lease(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_face_job(UUID, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.persist_face_results(UUID, BIGINT, JSONB) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.recover_expired_face_jobs() TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_face_jobs(TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.renew_face_job_lease(UUID, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_face_job(UUID, BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.persist_face_results(UUID, BIGINT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION public.enable_people_consent(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.withdraw_people_consent(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enable_people_consent(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.withdraw_people_consent(UUID) TO authenticated, service_role;
