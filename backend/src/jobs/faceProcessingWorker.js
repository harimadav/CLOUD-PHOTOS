import os from 'node:os';
import {
  claimFaceJobs,
  failFaceJob,
  persistFaceResults,
  renewFaceJobLease,
} from '../services/faceJobService.js';
import { detectAndEmbedFaces } from '../services/faceEngineService.js';
import { fetchMediaBytesForUser } from '../services/mediaDeliveryService.js';
import { assignUnassignedFacesForMedia } from '../services/personMatchingService.js';
import { thumbnailCache } from '../services/thumbnailCache.js';
import { getRemainingFloodWaitSeconds } from '../integrations/telegram/telegramClientManager.js';

export function buildWorkerId() {
  return `face-worker-${os.hostname()}-${process.pid}`;
}

export async function processSingleFaceJob(job, deps = {}) {
  const fetchBytes = deps.fetchMediaBytesForUser || fetchMediaBytesForUser;
  const detectFaces = deps.detectAndEmbedFaces || detectAndEmbedFaces;
  const persist = deps.persistFaceResults || persistFaceResults;
  const assignFaces = deps.assignUnassignedFacesForMedia || assignUnassignedFacesForMedia;
  const failJob = deps.failFaceJob || failFaceJob;
  const renewLease = deps.renewFaceJobLease || renewFaceJobLease;

  try {
    const { buffer } = deps.fetchMediaBytesForUser
      ? await fetchBytes({ userId: job.user_id, mediaId: job.media_id })
      : await thumbnailCache.getOrFetch(job.user_id, job.media_id, () =>
          fetchBytes({ userId: job.user_id, mediaId: job.media_id })
        );

    await renewLease({ jobId: job.id, fencingToken: job.fencing_token }).catch(() => {});

    const faces = await detectFaces(buffer);
    const outcome = await persist({
      jobId: job.id,
      fencingToken: job.fencing_token,
      faces,
    });

    if (outcome === 'COMPLETED' && faces.length > 0) {
      await assignFaces({ userId: job.user_id, mediaId: job.media_id });
    }

    return {
      jobId: job.id,
      outcome,
      facesDetected: faces.length,
    };
  } catch (err) {
    await failJob({
      jobId: job.id,
      fencingToken: job.fencing_token,
      errorMessage: err?.message || 'Face processing failed',
    }).catch(() => {});

    return {
      jobId: job.id,
      outcome: 'FAILED',
      error: err?.message || 'Face processing failed',
    };
  }
}

export async function runFaceProcessingBatch(
  { workerId = buildWorkerId(), batchSize = 3 } = {},
  deps = {}
) {
  const claim = deps.claimFaceJobs || claimFaceJobs;
  const jobs = await claim({ workerId, limit: batchSize });
  const results = [];

  for (const job of jobs) {
    const res = await processSingleFaceJob(job, deps);
    results.push(res);
  }

  return {
    claimed: jobs.length,
    results,
  };
}


let workerActive = false;
let workerTimer = null;
let cycleInFlight = false;

export async function wakeFaceProcessingWorker() {
  if (!workerActive || cycleInFlight) return;
  if (getRemainingFloodWaitSeconds() > 0) return;
  cycleInFlight = true;
  try {
    let keepDraining = true;
    while (workerActive && keepDraining) {
      if (getRemainingFloodWaitSeconds() > 0) break;
      const { claimed, results } = await runFaceProcessingBatch({ batchSize: 1 });
      const hitFloodWait = results.some((r) =>
        String(r?.error || '').toUpperCase().includes('FLOOD_WAIT')
      );
      if (hitFloodWait || getRemainingFloodWaitSeconds() > 0) {
        keepDraining = false;
        break;
      }
      keepDraining = claimed > 0;
      if (keepDraining) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  } catch (err) {
    console.error('Face processing worker cycle error', { error: err?.message });
  } finally {
    cycleInFlight = false;
  }
}

export function startFaceProcessingWorker({ pollIntervalMs = 5000 } = {}) {
  if (workerActive) return;
  workerActive = true;

  const scheduleNext = () => {
    if (!workerActive) return;
    workerTimer = setTimeout(async () => {
      await wakeFaceProcessingWorker();
      scheduleNext();
    }, pollIntervalMs);
    if (typeof workerTimer.unref === 'function') {
      workerTimer.unref();
    }
  };

  wakeFaceProcessingWorker().finally(scheduleNext);
}

export function stopFaceProcessingWorker() {
  workerActive = false;
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
}
