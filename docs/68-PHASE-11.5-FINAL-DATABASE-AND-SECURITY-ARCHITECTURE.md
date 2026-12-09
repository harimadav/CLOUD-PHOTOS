# 68 — Phase 11.5: Final Database & Security Architecture

**Status:** PROPOSED (Design & Documentation Only — No Migration 6 created, no source files modified)  
**Date:** 2026-12-04  
**Render Compatibility:** Permanent requirement; live Render Linux x64 verification is **DEFERRED** to Phase 13.

---

## 1. Executive Summary
This document finalizes the PostgreSQL schema, composite foreign keys, biometric validation, lease-based worker queue, consent-withdrawal locking, Trash lifecycle, and RLS/privilege model for Phase 11 (People).

---

## 2. Corrected Database Schema (PROPOSED)

```sql
-- 1. Profiles opt-in columns (no authenticated UPDATE grant)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS people_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS people_consent_at TIMESTAMPTZ;

-- 2. Prerequisite unique constraints for composite FKs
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

ALTER TABLE public.people
  ADD CONSTRAINT fk_people_rep_face_owner
  FOREIGN KEY (representative_face_id, user_id)
  REFERENCES public.faces(id, user_id)
  ON DELETE SET NULL (representative_face_id);

-- 5. Face processing jobs table
CREATE TABLE public.face_processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_id UUID NOT NULL,
  model_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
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
    REFERENCES public.media(id, user_id) ON DELETE CASCADE
);
```

---

## 3. Corrected Composite Foreign Keys
- **Why previous `ON DELETE SET NULL` was unsafe:** Plain `ON DELETE SET NULL` on a composite FK `(person_id, user_id)` or `(representative_face_id, user_id)` attempts to set **both** columns to `NULL`, which fails because `user_id` is `NOT NULL`.
- **Fix:** Use PostgreSQL 15+ column-specific `ON DELETE SET NULL (person_id)` and `ON DELETE SET NULL (representative_face_id)` so only the relationship column is nullified while `user_id` remains intact.

---

## 4. Embedding & Bounding-Box Validation

### Embedding Validation (`is_valid_l2_embedding`)
```sql
CREATE OR REPLACE FUNCTION public.is_valid_l2_embedding(vec REAL[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT array_length(vec, 1) = 128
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
- Enforces: exact 128 dimensions, no `NULL`/`NaN`/`±Infinity`, L2 norm within `1.0 ± 0.01`.

### Bounding-Box Validation (`is_valid_bbox`)
- Coordinates are **normalized `[0.0, 1.0]`** relative to the original image dimensions (`x1 < x2`, `y1 < y2`, finite JSON numbers):
```sql
CREATE OR REPLACE FUNCTION public.is_valid_bbox(b JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT jsonb_typeof(b) = 'object'
    AND b ?& array['x1', 'y1', 'x2', 'y2']
    AND jsonb_typeof(b->'x1') = 'number'
    AND jsonb_typeof(b->'y1') = 'number'
    AND jsonb_typeof(b->'x2') = 'number'
    AND jsonb_typeof(b->'y2') = 'number'
    AND (b->>'x1')::double precision >= 0.0
    AND (b->>'y1')::double precision >= 0.0
    AND (b->>'x2')::double precision <= 1.0
    AND (b->>'y2')::double precision <= 1.0
    AND (b->>'x2')::double precision > (b->>'x1')::double precision
    AND (b->>'y2')::double precision > (b->>'y1')::double precision;
$$;
```

---

## 5. Worker Queue Architecture & State Transitions
- **States:** `pending` -> `processing` -> `completed` | `failed` | `skipped`.
- **Atomic Claiming (`FOR UPDATE SKIP LOCKED`):**
  1. First, mark any expired `processing` jobs where `attempts >= max_attempts` as `failed` (`lease_expires_at < now()`), clearing `locked_by`, `locked_at`, `lease_expires_at`.
  2. Claim up to `N` jobs where `(status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= now())) OR (status = 'processing' AND lease_expires_at < now() AND attempts < max_attempts)`, setting `status = 'processing'`, `locked_by = p_worker_id`, `locked_at = now()`, `lease_expires_at = now() + interval '5 minutes'`, `heartbeat_at = now()`, `started_at = COALESCE(started_at, now())`, `attempts = attempts + 1`.
- **Heartbeat Renewal:** Worker periodically updates `heartbeat_at = now(), lease_expires_at = now() + interval '5 minutes'` where `id = job_id AND locked_by = p_worker_id AND status = 'processing'`.
- **Terminal Completion:** Clear `locked_by = NULL, locked_at = NULL, lease_expires_at = NULL`, set `completed_at = now()`.

---

## 6. Consent Withdrawal Transaction & Locking Design
To prevent the race where a worker checks `people_enabled = true`, the user withdraws consent and deletes biometric rows, and the worker then inserts new `faces`:
- **Both** `withdraw_people_consent(p_user_id)` and `persist_face_results(p_job_id, p_worker_id, ...)` **must** lock the user's `profiles` row first:
```sql
SELECT people_enabled FROM public.profiles WHERE id = p_user_id FOR UPDATE;
```
- **In `withdraw_people_consent`:**
  1. `SELECT ... FROM public.profiles WHERE id = p_user_id FOR UPDATE;`
  2. `UPDATE public.profiles SET people_enabled = false, people_consent_at = NULL WHERE id = p_user_id;`
  3. `DELETE FROM public.faces WHERE user_id = p_user_id;`
  4. `DELETE FROM public.people WHERE user_id = p_user_id;`
  5. `UPDATE public.face_processing_jobs SET status = 'skipped', locked_by = NULL, lease_expires_at = NULL WHERE user_id = p_user_id AND status IN ('pending', 'processing');`
- **In `persist_face_results`:**
  1. `SELECT people_enabled FROM public.profiles WHERE id = v_user_id FOR UPDATE;`
  2. Verify `people_enabled = true`, `media.status = 'active'`, and `job.locked_by = p_worker_id AND job.status = 'processing'`.
  3. If any check fails, mark job `skipped` and insert **no** `faces`.

---

## 7. Media Lifecycle & Trash Handling
- **Moved to Trash (`status = 'trashed'`) while pending/processing:** Worker's persistence transaction checks `media.status = 'active'`; if `trashed`, no `faces` are inserted and the job is marked `skipped`.
- **Already processed before Trash:** Existing `faces` remain in the database while `media.status = 'trashed'` (so restoring from Trash restores People associations without re-scanning), but People gallery queries **always** filter `JOIN public.media m ON m.id = f.media_id WHERE m.status = 'active'`.
- **Restored from Trash (`status = 'active'`):** Existing `faces` become visible again; if no `completed` job exists for `model_version`, a new job is enqueued.
- **Permanently Deleted (`DELETE FROM public.media`):** `ON DELETE CASCADE` removes all `faces` and `face_processing_jobs`.

---

## 8. RLS & Privilege Model
- **VERIFIED (Migration 4):** `REVOKE UPDATE ON public.profiles FROM authenticated; GRANT UPDATE (display_name, avatar_url) ON public.profiles TO authenticated;` — `people_enabled` and `people_consent_at` remain non-updatable by `authenticated` directly.
- **PROPOSED:** Enable RLS on `people`, `faces`, `face_processing_jobs` (`auth.uid() = user_id`), and `REVOKE SELECT (embedding) ON public.faces FROM authenticated;` so authenticated clients can never read raw biometric embeddings directly.
- **Service-role limitation:** `supabaseAdmin` bypasses RLS; all backend services must enforce `authenticate` + `.eq('user_id', req.user.id)`.

---

## 9. Render Compatibility Considerations
- `face_processing_jobs` is durable in PostgreSQL across Render restarts/deploys (no Redis).
- Ephemeral filesystem: `.onnx` models are downloaded/verified by SHA-256 on startup.
- Bounded concurrency (1–2 jobs at a time) keeps RSS within Render limits.

---

## 10. Migration 6 Implementation Sequence
1. Add `people_enabled`, `people_consent_at` to `profiles`.
2. Add `uq_media_id_user` to `media`.
3. Create `is_valid_l2_embedding` and `is_valid_bbox`.
4. Create `people`, `faces`, and `fk_people_rep_face_owner`.
5. Create `face_processing_jobs` + indexes.
6. Enable RLS, policies, and `REVOKE SELECT (embedding) ON public.faces FROM authenticated`.
7. Create RPCs (`claim_face_jobs`, `persist_face_results`, `withdraw_people_consent`).

---

## 11. Risks & Unresolved Decisions
- **UNVERIFIED:** Live Render Linux x64 execution (deferred to Phase 13).
- **PROPOSED:** Confirm whether `faces` should be retained during the 48-hour Trash window (recommended above) or deleted immediately on Trash.

---

## 12. Final Verification Checklist (For Phase 11.6+)
- [ ] Migration 6 applies cleanly on Supabase PostgreSQL 15+.
- [ ] Cross-user FK inserts fail at DB level.
- [ ] `NaN`, wrong-dimension, and unnormalized embeddings fail `CHECK`.
- [ ] Consent withdrawal + concurrent worker race test passes.
- [ ] Stale lease recovery + `max_attempts` terminal failure test passes.
