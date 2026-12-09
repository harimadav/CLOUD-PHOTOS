import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

export const DEFAULT_FACE_MODEL_VERSION = 'yunet_2023mar+sface_2021dec';

export async function enqueueFaceJobForMedia(
  { userId, mediaId, mediaType, status, modelVersion = DEFAULT_FACE_MODEL_VERSION },
  db = supabaseAdmin
) {
  if (!userId || !mediaId) {
    return { enqueued: false, reason: 'INVALID_INPUT' };
  }
  if (mediaType !== 'photo') {
    return { enqueued: false, reason: 'UNSUPPORTED_MEDIA_TYPE' };
  }
  if (status !== 'active') {
    return { enqueued: false, reason: 'MEDIA_INACTIVE' };
  }

  const { data: profile, error: profileError } = await db
    .from('profiles')
    .select('people_enabled')
    .eq('id', userId)
    .maybeSingle();

  if (profileError) {
    throw new AppError('Failed to verify People consent.', 500, 'DB_ERROR');
  }
  if (!profile?.people_enabled) {
    return { enqueued: false, reason: 'CONSENT_DISABLED' };
  }

  const { data, error } = await db
    .from('face_processing_jobs')
    .upsert(
      {
        user_id: userId,
        media_id: mediaId,
        model_version: modelVersion,
        status: 'pending',
      },
      { onConflict: 'media_id,model_version', ignoreDuplicates: true }
    )
    .select('id, status')
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to enqueue face processing job.', 500, 'DB_ERROR');
  }

  return {
    enqueued: Boolean(data),
    job: data || null,
    reason: data ? 'ENQUEUED' : 'DUPLICATE_SKIPPED',
  };
}

export async function claimFaceJobs({ workerId, limit = 5 }, db = supabaseAdmin) {
  const { data, error } = await db.rpc('claim_face_jobs', {
    p_worker_id: workerId,
    p_limit: limit,
  });
  if (error) {
    throw new AppError(error.message || 'Failed to claim face jobs.', 500, 'DB_ERROR');
  }
  return data || [];
}

export async function renewFaceJobLease({ jobId, fencingToken }, db = supabaseAdmin) {
  const { data, error } = await db.rpc('renew_face_job_lease', {
    p_job_id: jobId,
    p_fencing_token: fencingToken,
  });
  if (error) {
    throw new AppError(error.message || 'Failed to renew face job lease.', 500, 'DB_ERROR');
  }
  return Boolean(data);
}

export async function failFaceJob({ jobId, fencingToken, errorMessage }, db = supabaseAdmin) {
  const { data, error } = await db.rpc('fail_face_job', {
    p_job_id: jobId,
    p_fencing_token: fencingToken,
    p_error: String(errorMessage || 'Unknown processing error'),
  });
  if (error) {
    throw new AppError(error.message || 'Failed to mark face job failed.', 500, 'DB_ERROR');
  }
  return Boolean(data);
}

export async function recoverExpiredFaceJobs(db = supabaseAdmin) {
  const { data, error } = await db.rpc('recover_expired_face_jobs');
  if (error) {
    throw new AppError(error.message || 'Failed to recover expired face jobs.', 500, 'DB_ERROR');
  }
  return Number(data || 0);
}

export async function persistFaceResults({ jobId, fencingToken, faces }, db = supabaseAdmin) {
  const { data, error } = await db.rpc('persist_face_results', {
    p_job_id: jobId,
    p_fencing_token: fencingToken,
    p_faces: faces || [],
  });
  if (error) {
    throw new AppError(error.message || 'Failed to persist face results.', 500, 'DB_ERROR');
  }
  return data;
}
