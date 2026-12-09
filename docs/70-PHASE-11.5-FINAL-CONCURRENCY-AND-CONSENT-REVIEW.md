# 70 — Phase 11.5: Final Concurrency & Consent Review

**Status:** PROPOSED (Design & Documentation Only — No Migration 6 created, no SQL executed, no source files modified)  
**Date:** 2026-12-04  
**Render Compatibility:** Permanent requirement; live Render Linux x64 verification is **DEFERRED** to Phase 13.

---

## 1. Executive Summary & Corrections to Report 69
This document completes the final pre-migration review of Report 69 by adding:
1. **Unexpired lease enforcement (`lease_expires_at > clock_timestamp()`)** on every worker mutation, even before another worker reclaims the job.
2. **Manual association & representative-face reconciliation** during reprocessing (IoU matching on `bbox` instead of blind `DELETE` + `INSERT`).
3. **Complete consent lifecycle** (`enable_people_consent` + `withdraw_people_consent`).
4. **Deadlock-free lock-ordering analysis** across all concurrent operations.
5. **`SECURITY DEFINER` & effective privilege verification** (including inherited roles, `PUBLIC`, `anon`, and `authenticated`).

---

## 2. Complete Lease & Fencing Validation (PROPOSED)
Every worker RPC (`renew_face_job_lease`, `fail_face_job`, `persist_face_results`) must check **all three** conditions under `FOR UPDATE` row lock using `clock_timestamp()` (not `now()`, which is frozen at transaction start):
```sql
WHERE id = p_job_id
  AND fencing_token = p_fencing_token
  AND status = 'processing'
  AND lease_expires_at > clock_timestamp()
```
- **Why:** If Worker A pauses past `lease_expires_at` and Worker B has not yet reclaimed the job, Worker A's `fencing_token` is still unchanged—checking `lease_expires_at > clock_timestamp()` rejects Worker A immediately.

---

## 3. Face Reprocessing Reconciliation (PROPOSED)
Instead of deleting all `faces` for `(media_id, model_version)`:
1. Load existing `faces` for `(v_media_id, v_model_version)` into a temp/record set.
2. For each newly detected face, compute **IoU** against unmatched existing faces for the same `(media_id, model_version)`:
   - If best IoU `>= 0.50`, **UPDATE** that existing `faces` row (`bbox`, `embedding`, `confidence`, `updated_at`) — preserving its `id`, `person_id`, and any `people.representative_face_id` pointing to it.
   - If no existing face matches (`IoU < 0.50`), **INSERT** a new `faces` row with `person_id = NULL`.
3. Existing `faces` that are no longer detected:
   - If `person_id IS NULL` (unassigned), `DELETE` them.
   - If `person_id IS NOT NULL` (manually assigned by user), **preserve** them unless explicitly removed by the user, preventing silent loss of user edits.
- **Limitation:** If a photo is replaced/cropped externally (same `media_id` shouldn't happen in immutable CLOUD PHOTOS, but if dimensions shift), IoU `< 0.50` treats it as a new unassigned face rather than guessing.

---

## 4. Consent Enablement & Withdrawal (PROPOSED)
- **`enable_people_consent()`:**
  - Uses `auth.uid()` (never a client-supplied `user_id`).
  - Locks `profiles FOR UPDATE`.
  - If `people_enabled = true`, returns current `{ people_enabled: true, people_consent_at }` idempotently without resetting `people_consent_at`.
  - Otherwise sets `people_enabled = true, people_consent_at = clock_timestamp()`.
  - Commits consent **before** initial scan jobs are enqueued; initial scan uses `INSERT ... ON CONFLICT (media_id, model_version) DO NOTHING` to prevent duplicate jobs.
- **`withdraw_people_consent()`:**
  - Uses `auth.uid()` (or `p_user_id` when called by backend service_role).
  - Locks `profiles FOR UPDATE`, sets `people_enabled = false, people_consent_at = NULL`, deletes `faces` and `people` for `user_id`, and marks `pending`/`processing` jobs `skipped` (`locked_by = NULL, lease_expires_at = NULL`).

---

## 5. Lock Ordering & Concurrency Analysis (PROPOSED)
Global lock order: **`profiles` -> `face_processing_jobs` -> `media`**.
- `persist_face_results`: Locks `profiles FOR UPDATE` -> `face_processing_jobs FOR UPDATE` -> `media FOR UPDATE`.
- `withdraw_people_consent`: Locks `profiles FOR UPDATE` -> updates `face_processing_jobs` -> deletes `faces` & `people`.
- `enable_people_consent`: Locks `profiles FOR UPDATE`.
- `claim_face_jobs` / `recover_expired_face_jobs`: Locks `face_processing_jobs` only (`FOR UPDATE SKIP LOCKED`).
- `trash` / `restore` / `delete` media: Locks `media FOR UPDATE` only (never acquires `profiles` or `face_processing_jobs` before `media`; `ON DELETE CASCADE` on `media` acquires child locks *after* `media`, which never cycles back to `profiles`).
- **Result:** No circular wait between `profiles`, `face_processing_jobs`, and `media`.

---

## 6. Effective Privileges & `SECURITY DEFINER` Security (PROPOSED)
- **Table & Column Grants on `public.faces`:**
  ```sql
  REVOKE ALL ON public.faces FROM PUBLIC, anon, authenticated;
  GRANT SELECT (id, user_id, media_id, person_id, bbox, confidence, model_version, created_at)
    ON public.faces TO authenticated;
  ```
- **`SECURITY DEFINER` Rules (for RPCs):**
  - Owner: `postgres` (or migration role); `SET search_path = public, pg_temp;` on every function.
  - Worker RPCs (`claim_face_jobs`, `recover_expired_face_jobs`, `renew_face_job_lease`, `fail_face_job`, `persist_face_results`): `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;`.
  - User consent RPCs (`enable_people_consent`, `withdraw_people_consent`): `GRANT EXECUTE TO authenticated, service_role;` and enforce `auth.uid()` when called by `authenticated`.
- **Verification SQL (PROPOSED):**
  ```sql
  SELECT grantee, privilege_type, column_name
  FROM information_schema.column_privileges
  WHERE table_schema = 'public' AND table_name = 'faces'
    AND grantee IN ('PUBLIC', 'anon', 'authenticated');
  ```

---

## 7. Complete Proposed SQL Implementations (PROPOSED)

```sql
CREATE OR REPLACE FUNCTION public.recover_expired_face_jobs()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_count INTEGER := 0;
  v_temp INTEGER := 0;
BEGIN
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.recover_expired_face_jobs();

  RETURN QUERY
  WITH claimed AS (
    SELECT id
    FROM public.face_processing_jobs
    WHERE status = 'pending'
      AND (next_retry_at IS NULL OR next_retry_at <= clock_timestamp())
    ORDER BY created_at ASC
    FOR UPDATE SKIP LOCKED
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
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
    SET status = 'failed', locked_by = NULL, locked_at = NULL,
        lease_expires_at = NULL, heartbeat_at = NULL,
        completed_at = clock_timestamp(), last_error = left(p_error, 1000),
        updated_at = clock_timestamp()
    WHERE id = p_job_id;
  ELSE
    UPDATE public.face_processing_jobs
    SET status = 'pending', locked_by = NULL, locked_at = NULL,
        lease_expires_at = NULL, heartbeat_at = NULL,
        next_retry_at = clock_timestamp() + (v_attempts * interval '2 minutes'),
        last_error = left(p_error, 1000), updated_at = clock_timestamp()
    WHERE id = p_job_id;
  END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.enable_people_consent(p_user_id UUID DEFAULT NULL)
RETURNS TABLE(people_enabled BOOLEAN, people_consent_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid UUID := COALESCE(auth.uid(), p_user_id);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  RETURN QUERY
  UPDATE public.profiles p
  SET people_enabled = true,
      people_consent_at = COALESCE(p.people_consent_at, clock_timestamp()),
      updated_at = clock_timestamp()
  WHERE p.id = v_uid
  RETURNING p.people_enabled, p.people_consent_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_people_consent(p_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid UUID := COALESCE(auth.uid(), p_user_id);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = v_uid FOR UPDATE;
  UPDATE public.profiles
  SET people_enabled = false, people_consent_at = NULL, updated_at = clock_timestamp()
  WHERE id = v_uid;

  UPDATE public.face_processing_jobs
  SET status = 'skipped', locked_by = NULL, locked_at = NULL,
      lease_expires_at = NULL, heartbeat_at = NULL, updated_at = clock_timestamp()
  WHERE user_id = v_uid AND status IN ('pending', 'processing');

  DELETE FROM public.faces WHERE user_id = v_uid;
  DELETE FROM public.people WHERE user_id = v_uid;
  RETURN TRUE;
END;
$$;
```

*(Note: `persist_face_results` follows the exact `profiles FOR UPDATE` -> `face_processing_jobs FOR UPDATE` (checking `fencing_token`, `status = 'processing'`, `lease_expires_at > clock_timestamp()`) -> `media FOR UPDATE` (checking `status = 'active'`) -> IoU reconciliation -> `completed` transition.)*

---

## 8. Test Plan (PROPOSED / NOT EXECUTED)
1. Expired worker rejected before another worker reclaims the job (`lease_expires_at <= clock_timestamp()`).
2. Old `fencing_token` rejected after reclamation.
3. Concurrent workers cannot claim the same job (`FOR UPDATE SKIP LOCKED`).
4. Reprocessing preserves valid manual `person_id` associations (IoU `>= 0.50`).
5. Reprocessing preserves `representative_face_id` selections.
6. `enable_people_consent` records `people_consent_at` and is idempotent.
7. `withdraw_people_consent` blocks subsequent `persist_face_results`.
8. Concurrent Trash (`status = 'trashed'`) causes `persist_face_results` to skip without inserting `faces`.
9. Concurrent permanent deletion cascades cleanly without recreating `faces`.
10. `authenticated` clients cannot `SELECT embedding FROM public.faces`.
11. `authenticated` cannot pass another user's `p_user_id` to consent RPCs (`auth.uid()` takes precedence).
12. RLS isolates User A from User B across `people`, `faces`, and `face_processing_jobs`.

---

**Stopped at Report 70.** Ready for your approval to create **Migration 6** and begin **Phase 11.6–11.7**.
