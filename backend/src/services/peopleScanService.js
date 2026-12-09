import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { DEFAULT_FACE_MODEL_VERSION } from './faceJobService.js';
import { getPeopleConsentStatus } from './peopleConsentService.js';

const SCAN_BATCH_SIZE = 100;

export async function enqueueInitialPeopleScan(
  userId,
  { modelVersion = DEFAULT_FACE_MODEL_VERSION, batchSize = SCAN_BATCH_SIZE } = {},
  db = supabaseAdmin
) {
  const consent = await getPeopleConsentStatus(userId, db);
  if (!consent.peopleEnabled) {
    throw new AppError('People feature consent must be enabled before scanning.', 403, 'CONSENT_REQUIRED');
  }

  let totalEligible = 0;
  let enqueuedCount = 0;
  let offset = 0;

  while (true) {
    const { data: mediaBatch, error: mediaErr } = await db
      .from('media')
      .select('id')
      .eq('user_id', userId)
      .eq('media_type', 'photo')
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .range(offset, offset + batchSize - 1);

    if (mediaErr) {
      throw new AppError('Failed to query eligible photos for scan.', 500, 'DB_ERROR');
    }

    if (!mediaBatch || mediaBatch.length === 0) {
      break;
    }

    totalEligible += mediaBatch.length;

    const rows = mediaBatch.map((m) => ({
      user_id: userId,
      media_id: m.id,
      model_version: modelVersion,
      status: 'pending',
    }));

    const { data: inserted, error: insertErr } = await db
      .from('face_processing_jobs')
      .upsert(rows, { onConflict: 'media_id,model_version', ignoreDuplicates: true })
      .select('id');

    if (insertErr) {
      throw new AppError('Failed to enqueue scan batch.', 500, 'DB_ERROR');
    }

    const mediaIds = mediaBatch.map((m) => m.id);

    // Check which media items actually have persisted face records
    const { data: existingFaces } = await db
      .from('faces')
      .select('media_id')
      .eq('user_id', userId)
      .in('media_id', mediaIds);
    const mediaWithFaces = new Set((existingFaces || []).map((f) => f.media_id));
    const mediaMissingFaces = mediaIds.filter((id) => !mediaWithFaces.has(id));

    const { data: requeued } = await db
      .from('face_processing_jobs')
      .update({
        status: 'pending',
        attempts: 0,
        next_retry_at: null,
        last_error: null,
      })
      .eq('user_id', userId)
      .eq('model_version', modelVersion)
      .in('media_id', mediaIds)
      .in('status', ['skipped', 'failed'])
      .select('id');

    let requeuedMissing = [];
    if (mediaMissingFaces.length > 0) {
      const { data: missingRes } = await db
        .from('face_processing_jobs')
        .update({
          status: 'pending',
          attempts: 0,
          next_retry_at: null,
          last_error: null,
        })
        .eq('user_id', userId)
        .eq('model_version', modelVersion)
        .in('media_id', mediaMissingFaces)
        .eq('status', 'completed')
        .select('id');
      requeuedMissing = missingRes || [];
    }

    enqueuedCount += (inserted?.length || 0) + (requeued?.length || 0) + requeuedMissing.length;

    if (mediaBatch.length < batchSize) {
      break;
    }
    offset += batchSize;
  }

  return {
    totalEligible,
    newlyEnqueued: enqueuedCount,
    modelVersion,
  };
}

export async function getPeopleScanStatus(userId, db = supabaseAdmin) {
  const consent = await getPeopleConsentStatus(userId, db);

  const { data: jobs, error } = await db
    .from('face_processing_jobs')
    .select('status')
    .eq('user_id', userId);

  if (error) {
    throw new AppError('Failed to retrieve People scan status.', 500, 'DB_ERROR');
  }

  const counts = {
    total: 0,
    pending: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    skipped: 0,
  };

  for (const job of jobs || []) {
    counts.total += 1;
    if (Object.prototype.hasOwnProperty.call(counts, job.status)) {
      counts[job.status] += 1;
    }
  }

  return {
    ...consent,
    counts,
  };
}
