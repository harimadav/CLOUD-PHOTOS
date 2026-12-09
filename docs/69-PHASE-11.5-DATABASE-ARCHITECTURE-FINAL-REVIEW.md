# 69 — Phase 11.5: Database Architecture Final Review

**Status:** PROPOSED (Design & Documentation Only — No Migration 6 created, no SQL executed, no source files modified)  
**Date:** 2026-12-04  
**Render Compatibility:** Permanent requirement; live Render Linux x64 verification is **DEFERRED** to Phase 13.

---

## 1. Executive Summary
This final review resolves all remaining PostgreSQL correctness, worker fencing, deadlock-free lock ordering, and effective privilege gaps from Report 68.

---

## 2. Complete Corrected Schema (PROPOSED)

```sql
-- 1. Profiles opt-in columns (Migration 4 column privileges preserved: no authenticated UPDATE)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS people_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS people_consent_at TIMESTAMPTZ;

-- 2. Prerequisite unique constraint on media for composite FKs
ALTER TABLE public.media ADD CONSTRAINT uq_media_id_user UNIQUE (id, user_id);

-- 3. People table
CREATE TABLE public.people (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT CHECK (name IS NULL OR char_length(trim(name)) BETWEEN 1 AND 120),
  representative_face_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_people_id_user UNIQUE (id, user_id)
);

-- 4. Faces table
CREATE TABLE public.faces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_id UUID NOT NULL,
  person_id UUID,
  bbox JSONB NOT NULL,
  embedding REAL[] NOT NULL,
  confidence REAL NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
  model_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_faces_id_user UNIQUE (id, user_id),
  CONSTRAINT fk_faces_media_owner FOREIGN KEY (media_id, user_id)
    REFERENCES public.media(id, user_id) ON DELETE CASCADE,
  CONSTRAINT fk_faces_person_owner FOREIGN KEY (person_id, user_id)
    REFERENCES public.people(id, user_id) ON DELETE SET NULL (person_id),
  CONSTRAINT chk_faces_embedding CHECK (public.is_valid_l2_embedding(embedding)),
  CONSTRAINT chk_faces_bbox CHECK (public.is_valid_bbox(bbox))
);

-- PostgreSQL 15+ column-specific SET NULL
ALTER TABLE public.people
  ADD CONSTRAINT fk_people_rep_face_owner
  FOREIGN KEY (representative_face_id, user_id)
  REFERENCES public.faces(id, user_id)
  ON DELETE SET NULL (representative_face_id);

-- 5. Face processing jobs table with fencing_token
CREATE TABLE public.face_processing_jobs (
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
```

---

## 3. Embedding & Bounding-Box Validation (PROPOSED)

### `is_valid_l2_embedding(REAL[])`
```sql
CREATE OR REPLACE FUNCTION public.is_valid_l2_embedding(vec REAL[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE STRICT AS $$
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
```

### `is_valid_bbox(JSONB)` (Safe `numeric` conversion, never throws)
```sql
CREATE OR REPLACE FUNCTION public.is_valid_bbox(b JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE STRICT AS $$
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
```

---

## 4. Worker Queue & Fencing-Token Design (PROPOSED)
- Every `claim_face_jobs` call atomically increments `fencing_token = fencing_token + 1` and returns `(id, user_id, media_id, model_version, fencing_token)`.
- `renew_face_job_lease`, `persist_face_results`, `fail_face_job`, and `skip` **all** require `WHERE id = p_job_id AND fencing_token = p_fencing_token AND status = 'processing'`.
- A stale worker that lost its lease (even with the same `worker_id`) has an outdated `fencing_token` and is rejected with 0 rows affected.

---

## 5. Complete Transaction / RPC Logic (PROPOSED)

1. **`recover_expired_face_jobs()`:** Marks `processing` jobs with `lease_expires_at < now()` and `attempts >= max_attempts` as `failed` (`locked_by = NULL, lease_expires_at = NULL, completed_at = now()`), and resets `attempts < max_attempts` to `pending` (`locked_by = NULL, lease_expires_at = NULL, next_retry_at = now() + interval '1 minute'`).
2. **`claim_face_jobs(p_worker_id TEXT, p_limit INT)`:** Runs `recover_expired_face_jobs()` first, then `SELECT ... FROM face_processing_jobs WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= now()) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT p_limit`, updating `status = 'processing', fencing_token = fencing_token + 1, locked_by = p_worker_id, locked_at = now(), lease_expires_at = now() + interval '5 minutes', heartbeat_at = now(), started_at = COALESCE(started_at, now()), attempts = attempts + 1`.
3. **`renew_face_job_lease(p_job_id UUID, p_fencing_token BIGINT)`:** Updates `heartbeat_at = now(), lease_expires_at = now() + interval '5 minutes'` where `id = p_job_id AND fencing_token = p_fencing_token AND status = 'processing'`.
4. **`fail_face_job(p_job_id UUID, p_fencing_token BIGINT, p_error TEXT)`:** If `attempts >= max_attempts`, sets `status = 'failed', completed_at = now()`; else sets `status = 'pending', next_retry_at = now() + (attempts * interval '2 minutes')`. Always clears `locked_by = NULL, lease_expires_at = NULL`.
5. **`persist_face_results(p_job_id UUID, p_fencing_token BIGINT, p_faces JSONB)`:** Locks `profiles` -> `face_processing_jobs` -> `media` (see Section 6), verifies `people_enabled = true`, `fencing_token = p_fencing_token`, `job.status = 'processing'`, and `media.status = 'active'`; inserts `faces` idempotently (`DELETE` prior faces for `(media_id, model_version)` if re-run, then `INSERT`), and marks job `completed` with `locked_by = NULL, lease_expires_at = NULL, completed_at = now()`.

---

## 6. Consent & Media Lifecycle Locking (PROPOSED)
- **Consistent Lock Ordering (Deadlock-Free):** Always acquire row locks in order:
  1. `public.profiles` (`FOR UPDATE`)
  2. `public.face_processing_jobs` (`FOR UPDATE`)
  3. `public.media` (`FOR UPDATE`)
- **`withdraw_people_consent(p_user_id)`:** Locks `profiles FOR UPDATE`, sets `people_enabled = false, people_consent_at = NULL`, deletes `faces` and `people` for `p_user_id`, and marks `pending`/`processing` jobs `skipped` (`locked_by = NULL, lease_expires_at = NULL`). Any in-flight worker calling `persist_face_results` blocks on `profiles FOR UPDATE`, then sees `people_enabled = false` and aborts without inserting `faces`.
- **Trash / Restore / Permanent Delete:** `persist_face_results` locks `media FOR UPDATE` and checks `media.status = 'active'`. If `trashed`/`deleting`, it marks the job `skipped` and inserts no `faces`. Existing `faces` remain hidden while `media.status = 'trashed'` and cascade-delete on permanent deletion.

---

## 7. RLS & Effective Privilege Model (PROPOSED)
- **VERIFIED (Migration 4):** `profiles` allows `authenticated` `UPDATE` only on `(display_name, avatar_url)`.
- **PROPOSED for `public.faces`:**
  ```sql
  REVOKE ALL ON public.faces FROM PUBLIC, anon, authenticated;
  GRANT SELECT (id, user_id, media_id, person_id, bbox, confidence, model_version, created_at)
    ON public.faces TO authenticated;
  ```
- **Verification SQL:**
  ```sql
  SELECT grantee, privilege_type, column_name
  FROM information_schema.column_privileges
  WHERE table_schema = 'public' AND table_name = 'faces' AND grantee = 'authenticated';
  ```
- **RLS:** Enabled on `people`, `faces`, `face_processing_jobs` with `auth.uid() = user_id`. `supabaseAdmin` bypasses RLS, so all backend services must enforce `authenticate` + `.eq('user_id', req.user.id)`.

---

## 8. Indexes & Constraints (PROPOSED)
- `idx_people_user_updated ON public.people (user_id, updated_at DESC)`
- `idx_faces_user_person ON public.faces (user_id, person_id)`
- `idx_faces_user_media ON public.faces (user_id, media_id)`
- `idx_face_jobs_claim ON public.face_processing_jobs (status, next_retry_at, created_at) WHERE status = 'pending'`
- `idx_face_jobs_expired ON public.face_processing_jobs (lease_expires_at) WHERE status = 'processing'`
- `idx_face_jobs_user_status ON public.face_processing_jobs (user_id, status)`

---

## 9. Migration 6 Implementation & Rollback Sequence (PROPOSED)
- **Forward:** Add `profiles` columns -> `uq_media_id_user` -> validation functions -> `people` & `faces` -> `fk_people_rep_face_owner` -> `face_processing_jobs` & indexes -> RLS & grants -> RPCs.
- **Rollback:** Drop RPCs -> drop `face_processing_jobs` -> drop `fk_people_rep_face_owner` -> drop `faces`, `people` -> drop validation functions -> drop `uq_media_id_user` -> drop `profiles` columns.

---

## 10. SQL Verification & Test Plan (PROPOSED — Not Executed)
1. **Embedding validation:** 128-D normalized (pass); 127-D, 129-D, 2D array, `NULL` element, `NaN`, `+Infinity`, `-Infinity`, zero vector, unnormalized vector (all rejected).
2. **BBox validation:** `{x1:0.1,y1:0.2,x2:0.5,y2:0.8}` (pass); string coords, missing keys, `<0`, `>1`, `x2=x1`, non-object JSON (all return `FALSE`, no exception).
3. **Fencing token:** Stale worker with old `fencing_token` rejected on `renew`, `persist`, `fail`.
4. **Concurrency:** `withdraw_people_consent` + `persist_face_results` race; `media` Trash + `persist_face_results` race.
5. **Privileges & RLS:** `authenticated` `SELECT embedding FROM public.faces` denied; User A cannot read User B's `people`/`faces`/`face_processing_jobs`.

---

## 11. Remaining Risks & Unresolved Decisions
- **UNVERIFIED:** Live Render Linux x64 execution (deferred to Phase 13).
- **PROPOSED:** Confirm PostgreSQL 15+ on Supabase target instance for column-specific `ON DELETE SET NULL (col)`.

---

## 12. Final Approval Checklist
- [ ] Approve Report 69 final database & security architecture.
- [ ] Authorize creating **Migration 6** and proceeding to **Phase 11.6–11.7**.
