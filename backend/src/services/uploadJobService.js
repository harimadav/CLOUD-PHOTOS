import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/AppError.js';

export const ALLOWED_TRANSITIONS = {
  pending: new Set(['uploading', 'failed']),
  uploading: new Set(['media_pending', 'failed']),
  retrying: new Set(['uploading', 'failed']),
  media_pending: new Set(['completed', 'compensation_pending']),
  compensation_pending: new Set(['failed', 'compensation_failed']),
  failed: new Set(['retrying']),
  completed: new Set(),
  compensation_failed: new Set(),
};

export function assertValidTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw new AppError(
      `Invalid upload job transition: ${fromStatus} -> ${toStatus}`,
      409,
      'INVALID_JOB_TRANSITION'
    );
  }
}

export async function createOrResumeJob(
  { userId, userEmail = '', idempotencyKey, fileChecksum },
  db = supabaseAdmin
) {
  if (!userId || !idempotencyKey || !fileChecksum) {
    throw new AppError('userId, idempotencyKey, and fileChecksum are required.', 400, 'INVALID_JOB_INPUT');
  }

  // Ensure profile row exists for authenticated user (heals accounts created before trigger)
  await db
    .from('profiles')
    .upsert({ id: userId, email: userEmail || '' }, { onConflict: 'id', ignoreDuplicates: true });

  const { data: inserted, error: insertErr } = await db
    .from('upload_jobs')
    .insert({
      user_id: userId,
      idempotency_key: idempotencyKey,
      file_checksum: fileChecksum,
      status: 'pending',
    })
    .select()
    .single();

  if (!insertErr && inserted) {
    return { action: 'created', job: inserted };
  }

  if (insertErr?.code !== '23505') {
    logger.error('upload_jobs insert failed', {
      code: insertErr?.code || null,
      message: insertErr?.message || 'Unknown DB error',
    });
    throw new AppError('Failed to create upload job.', 500, 'DB_ERROR');
  }

  const { data: existing, error: fetchErr } = await db
    .from('upload_jobs')
    .select('*')
    .eq('user_id', userId)
    .eq('idempotency_key', idempotencyKey)
    .single();

  if (fetchErr || !existing) {
    throw new AppError('Failed to retrieve existing upload job.', 500, 'DB_ERROR');
  }

  if (!existing.file_checksum) {
    throw new AppError('Idempotency key cannot be reused for a job without a checksum.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
  }

  if (existing.file_checksum !== fileChecksum) {
    throw new AppError('Idempotency key already used for a different file.', 409, 'IDEMPOTENCY_KEY_CONFLICT');
  }

  if (existing.status === 'completed') {
    return { action: 'completed', job: existing };
  }

  if (['pending', 'uploading', 'retrying', 'media_pending'].includes(existing.status)) {
    throw new AppError('An upload with this idempotency key is already in progress.', 409, 'UPLOAD_IN_PROGRESS');
  }

  if (['compensation_pending', 'compensation_failed'].includes(existing.status)) {
    throw new AppError('Upload is awaiting compensation cleanup.', 409, 'COMPENSATION_ACTIVE');
  }

  if (existing.status === 'failed') {
    if (existing.telegram_message_id || String(existing.error_message || '').includes('outcome unknown')) {
      throw new AppError('Previous upload outcome is unknown; use a new idempotency key.', 409, 'UNKNOWN_OUTCOME_RETRY_BLOCKED');
    }

    const { data: retried, error: retryErr } = await db
      .from('upload_jobs')
      .update({
        status: 'retrying',
        retry_count: (existing.retry_count || 0) + 1,
        error_message: null,
      })
      .eq('id', existing.id)
      .eq('status', 'failed')
      .select()
      .single();

    if (retryErr || !retried) {
      throw new AppError('Failed to transition job to retrying.', 409, 'UPLOAD_IN_PROGRESS');
    }

    return { action: 'retrying', job: retried };
  }

  throw new AppError('Unsupported upload job state.', 409, 'INVALID_JOB_STATE');
}

export async function transitionJobStatus(
  jobId,
  fromStatus,
  toStatus,
  extraFields = {},
  db = supabaseAdmin,
  fencing = null
) {
  assertValidTransition(fromStatus, toStatus);

  let query = db
    .from('upload_jobs')
    .update({ status: toStatus, ...extraFields })
    .eq('id', jobId)
    .eq('status', fromStatus);

  if (fencing && fencing.workerId && fencing.fencingToken !== undefined) {
    query = query.eq('locked_by', fencing.workerId).eq('fencing_token', fencing.fencingToken);
  }

  const { data, error } = await query.select().single();

  if (error || !data) {
    throw new AppError('Failed to update upload job status.', 409, 'JOB_STATE_CONFLICT');
  }

  return data;
}

export async function persistTelegramReferences(
  jobId,
  fromStatus,
  { telegramChannelId, telegramMessageId },
  db = supabaseAdmin,
  fencing = null
) {
  if (!telegramChannelId || !telegramMessageId) {
    throw new AppError('Missing Telegram channel or message ID.', 502, 'TELEGRAM_INVALID_RESPONSE');
  }
  return transitionJobStatus(
    jobId,
    fromStatus,
    'media_pending',
    { telegram_channel_id: String(telegramChannelId), telegram_message_id: String(telegramMessageId) },
    db,
    fencing
  );
}

export async function createMediaRecord(
  {
    id,
    userId,
    fileName,
    mediaType,
    mimeType,
    fileSize,
    fileExtension,
    telegramChannelId,
    telegramMessageId,
    isEncrypted = false,
    wrappedDek = null,
    kekVersion = null,
    encFormatVersion = null,
  },
  db = supabaseAdmin
) {
  const row = {
    user_id: userId,
    file_name: fileName,
    media_type: mediaType,
    mime_type: mimeType,
    file_size: fileSize,
    file_extension: fileExtension,
    telegram_channel_id: String(telegramChannelId),
    telegram_message_id: String(telegramMessageId),
    status: 'active',
    is_encrypted: Boolean(isEncrypted),
    wrapped_dek: wrappedDek,
    kek_version: kekVersion,
    enc_format_version: encFormatVersion,
  };
  if (id) {
    row.id = id;
  }

  const { data, error } = await db
    .from('media')
    .insert(row)
    .select()
    .single();

  if (error || !data) {
    throw new AppError('Failed to persist media metadata.', 500, 'MEDIA_PERSIST_FAILED');
  }

  return data;
}

export async function markJobCompleted(jobId, mediaId, db = supabaseAdmin, fencing = null) {
  return transitionJobStatus(
    jobId,
    'media_pending',
    'completed',
    { media_id: mediaId, completed_at: new Date().toISOString() },
    db,
    fencing
  );
}

export async function markCompensationPending(jobId, errorMessage, db = supabaseAdmin, fencing = null) {
  return transitionJobStatus(
    jobId,
    'media_pending',
    'compensation_pending',
    { error_message: String(errorMessage || 'Media persistence failed').slice(0, 500) },
    db,
    fencing
  );
}

export const DEFAULT_LEASE_MS = 30_000;

export async function claimUploadLease(
  { jobId, userId, workerId, leaseMs = DEFAULT_LEASE_MS },
  db = supabaseAdmin
) {
  if (!jobId || !workerId) {
    throw new AppError('jobId and workerId are required to claim lease.', 400, 'INVALID_LEASE_REQUEST');
  }

  const { data: job, error: fetchErr } = await db
    .from('upload_jobs')
    .select('id, user_id, status, media_id, locked_by, lock_expires_at, fencing_token')
    .eq('id', jobId)
    .maybeSingle();

  if (fetchErr || !job) {
    throw new AppError('Upload session not found.', 404, 'UPLOAD_SESSION_NOT_FOUND');
  }
  if (userId && job.user_id !== userId) {
    throw new AppError('Upload session not found.', 404, 'UPLOAD_SESSION_NOT_FOUND');
  }

  const now = Date.now();
  const expiresAt = job.lock_expires_at ? new Date(job.lock_expires_at).getTime() : 0;
  const isLockedByOther = job.locked_by && job.locked_by !== workerId && expiresAt > now;
  if (isLockedByOther) {
    throw new AppError('Upload job is currently locked by another worker.', 409, 'UPLOAD_LOCKED');
  }

  const currentToken = Number(job.fencing_token || 0);
  const nextToken = currentToken + 1;
  const nextExpiresAt = new Date(now + leaseMs).toISOString();

  const { data: updated, error: updateErr } = await db
    .from('upload_jobs')
    .update({
      locked_by: workerId,
      lock_expires_at: nextExpiresAt,
      fencing_token: nextToken,
      updated_at: new Date(now).toISOString(),
    })
    .eq('id', jobId)
    .eq('fencing_token', currentToken)
    .select('id, user_id, status, media_id, locked_by, lock_expires_at, fencing_token')
    .maybeSingle();

  if (updateErr || !updated) {
    throw new AppError('Concurrent lease claim detected; retry.', 409, 'UPLOAD_LOCKED');
  }

  return updated;
}

export async function assertValidFencingToken(
  { jobId, workerId, fencingToken },
  db = supabaseAdmin
) {
  const { data: job, error } = await db
    .from('upload_jobs')
    .select('id, locked_by, lock_expires_at, fencing_token, status')
    .eq('id', jobId)
    .maybeSingle();

  if (error || !job) {
    throw new AppError('Upload job not found.', 404, 'UPLOAD_SESSION_NOT_FOUND');
  }
  if (Number(job.fencing_token || 0) !== Number(fencingToken) || job.locked_by !== workerId) {
    throw new AppError('Stale fencing token or lost worker ownership.', 409, 'STALE_FENCING_TOKEN');
  }
  if (job.lock_expires_at && new Date(job.lock_expires_at).getTime() <= Date.now()) {
    throw new AppError('Worker lease has expired.', 409, 'LEASE_EXPIRED');
  }
  return job;
}

export async function releaseUploadLease(
  { jobId, workerId, fencingToken },
  db = supabaseAdmin
) {
  await db
    .from('upload_jobs')
    .update({
      locked_by: null,
      lock_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .eq('locked_by', workerId)
    .eq('fencing_token', fencingToken);
}
