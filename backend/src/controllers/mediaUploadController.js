import crypto from 'node:crypto';
import path from 'node:path';
import { AppError } from '../utils/AppError.js';
import fs from 'node:fs/promises';
import { generateDek, wrapDek } from '../crypto/keyManagement.js';
import { encryptBuffer, CPENC1_VERSION } from '../crypto/cpenc1.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { enqueueFaceJobForMedia } from '../services/faceJobService.js';
import { wakeFaceProcessingWorker } from '../jobs/faceProcessingWorker.js';
import { generateAndUploadMediaThumbnail } from '../services/thumbnailStorageService.js';
import { cleanupTempFile } from '../utils/tempFileCleanup.js';
import { uploadFileToTelegram } from '../integrations/telegram/telegramUploadService.js';
import {
  createOrResumeJob,
  transitionJobStatus,
  persistTelegramReferences,
  createMediaRecord,
  markJobCompleted,
  markCompensationPending,
} from '../services/uploadJobService.js';
import { supabaseAdmin } from '../config/supabase.js';
import {
  initChunkedUpload,
  receiveChunk,
  getChunkedUploadStatus,
  finalizeChunkedUpload,
} from '../services/chunkedUploadService.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeMedia(media) {
  if (!media) return null;
  return {
    id: media.id,
    file_name: media.file_name,
    media_type: media.media_type,
    mime_type: media.mime_type,
    file_size: media.file_size,
    file_extension: media.file_extension,
    status: media.status,
    is_favorite: media.is_favorite,
    created_at: media.created_at,
  };
}

export async function uploadMedia(req, res, next) {
  try {
    const idempotencyKey = req.headers['x-idempotency-key'];
    if (!idempotencyKey || !UUID_REGEX.test(String(idempotencyKey))) {
      return next(new AppError('Valid X-Idempotency-Key UUID header is required.', 400, 'INVALID_IDEMPOTENCY_KEY'));
    }

    const { action, job } = await createOrResumeJob({
      userId: req.user.id,
      userEmail: req.user.email,
      idempotencyKey: String(idempotencyKey),
      fileChecksum: req.fileChecksum,
    });

    if (action === 'completed') {
      let existingMedia = null;
      if (job.media_id) {
        const { data } = await supabaseAdmin
          .from('media')
          .select('*')
          .eq('id', job.media_id)
          .eq('user_id', req.user.id)
          .maybeSingle();
        existingMedia = sanitizeMedia(data);
      }
      return sendSuccess(res, { media: existingMedia, job: { id: job.id, status: job.status } }, 200);
    }

    const activeJob = await transitionJobStatus(job.id, job.status, 'uploading');
    const mediaId = crypto.randomUUID();
    const encryptedPath = `${req.file.path}.cpenc1`;

    let plainBuffer;
    let kekVersion;
    let wrappedDek;
    let tgResult;
    try {
      plainBuffer = await fs.readFile(req.file.path);
      const dek = generateDek();
      let encryptedBuffer;
      try {
        encryptedBuffer = encryptBuffer({
          plaintext: plainBuffer,
          dek,
          userId: req.user.id,
          mediaId,
        });
        ({ kekVersion, wrappedDek } = wrapDek({
          dek,
          userId: req.user.id,
          mediaId,
        }));
      } finally {
        dek.fill(0);
      }

      await fs.writeFile(encryptedPath, encryptedBuffer);
      tgResult = await uploadFileToTelegram({
        filePath: encryptedPath,
        originalFilename: `${req.file.originalname}.cpenc1`,
      });
    } catch (tgErr) {
      const errMsg =
        tgErr?.outcome === 'OUTCOME_UNKNOWN'
          ? 'Upload interrupted; Telegram outcome unknown'
          : tgErr?.message || 'Telegram upload failed';
      await transitionJobStatus(activeJob.id, 'uploading', 'failed', {
        error_message: errMsg.slice(0, 500),
      }).catch(() => {});
      if (tgErr?.code === 'TELEGRAM_FLOOD_WAIT' && tgErr?.retryAfterSeconds) {
        res.setHeader('Retry-After', String(tgErr.retryAfterSeconds));
      }
      return next(new AppError(errMsg, tgErr?.code === 'TELEGRAM_FLOOD_WAIT' ? 429 : 502, tgErr?.code || 'TELEGRAM_UPLOAD_FAILED'));
    } finally {
      await cleanupTempFile(encryptedPath).catch(() => {});
    }

    const mediaPendingJob = await persistTelegramReferences(activeJob.id, 'uploading', tgResult);

    let media;
    try {
      const ext = path.extname(req.file.originalname || '').replace(/^\./, '').toLowerCase() || null;
      const mediaType = String(req.file.mimetype || '').startsWith('video/') ? 'video' : 'photo';

      media = await createMediaRecord({
        id: mediaId,
        userId: req.user.id,
        fileName: req.file.originalname,
        mediaType,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        fileExtension: ext,
        telegramChannelId: tgResult.telegramChannelId,
        telegramMessageId: tgResult.telegramMessageId,
        isEncrypted: true,
        wrappedDek,
        kekVersion,
        encFormatVersion: CPENC1_VERSION,
      });
    } catch (dbErr) {
      await markCompensationPending(mediaPendingJob.id, dbErr.message).catch(() => {});
      return next(dbErr);
    }

    const completedJob = await markJobCompleted(mediaPendingJob.id, media.id);

    if (String(media.mime_type || '').startsWith('image/') || String(media.mime_type || '').startsWith('video/')) {
      generateAndUploadMediaThumbnail({
        userId: req.user.id,
        mediaId: media.id,
        buffer: plainBuffer,
        mimeType: media.mime_type,
      }).catch(() => {});
    }

    enqueueFaceJobForMedia({
      userId: req.user.id,
      mediaId: media.id,
      mediaType: media.media_type,
      status: media.status,
    })
      .then((res) => {
        if (res?.enqueued) {
          wakeFaceProcessingWorker().catch(() => {});
        }
      })
      .catch((err) => {
        console.error('Failed to enqueue face processing job after upload', {
          mediaId: media.id,
          error: err?.message,
        });
      });

    return sendSuccess(
      res,
      {
        media: sanitizeMedia(media),
        job: { id: completedJob.id, status: completedJob.status },
      },
      201
    );
  } catch (err) {
    return next(err);
  } finally {
    await cleanupTempFile(req.file?.path).catch(() => {});
  }
}

export async function initChunkedUploadHandler(req, res, next) {
  try {
    const idempotencyKey = req.headers['x-idempotency-key'] || req.body?.idempotencyKey;
    const result = await initChunkedUpload({
      userId: req.user.id,
      userEmail: req.user.email,
      idempotencyKey,
      fileName: req.body?.fileName,
      mimeType: req.body?.mimeType,
      fileSize: req.body?.fileSize,
      chunkSize: req.body?.chunkSize,
      fileChecksum: req.body?.fileChecksum,
    });
    return sendSuccess(res, result, result.status === 'completed' ? 200 : 201);
  } catch (err) {
    return next(err);
  }
}

export async function uploadChunkHandler(req, res, next) {
  try {
    const chunkIndex = req.headers['x-chunk-index'] ?? req.query?.chunkIndex;
    const result = await receiveChunk({
      userId: req.user.id,
      uploadId: req.params.uploadId,
      chunkIndex,
      buffer: req.body,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function getChunkedUploadStatusHandler(req, res, next) {
  try {
    const result = await getChunkedUploadStatus({
      userId: req.user.id,
      uploadId: req.params.uploadId,
    });
    return sendSuccess(res, result, 200);
  } catch (err) {
    return next(err);
  }
}

export async function completeChunkedUploadHandler(req, res, next) {
  try {
    const result = await finalizeChunkedUpload({
      userId: req.user.id,
      uploadId: req.params.uploadId,
    });
    return sendSuccess(res, { media: sanitizeMedia(result.media), sha256: result.sha256 }, 201);
  } catch (err) {
    return next(err);
  }
}
