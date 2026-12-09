import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppError } from '../utils/AppError.js';
import { uploadFileToTelegram } from '../integrations/telegram/telegramUploadService.js';
import {
  createOrResumeJob,
  transitionJobStatus,
  persistTelegramReferences,
  createMediaRecord,
  markJobCompleted,
  markCompensationPending,
  claimUploadLease,
  assertValidFencingToken,
  releaseUploadLease,
} from './uploadJobService.js';
import { generateAndUploadMediaThumbnail } from './thumbnailStorageService.js';
import { supabaseAdmin } from '../config/supabase.js';

export const CHUNK_STAGING_BUCKET = 'cloud-photos-chunk-staging';
let stagingBucketEnsured = false;

async function ensureChunkStagingBucket(db = supabaseAdmin) {
  if (stagingBucketEnsured) return;
  const { data: buckets, error } = await db.storage.listBuckets();
  if (!error && Array.isArray(buckets) && buckets.some((b) => b.name === CHUNK_STAGING_BUCKET)) {
    stagingBucketEnsured = true;
    return;
  }
  await db.storage.createBucket(CHUNK_STAGING_BUCKET, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['application/octet-stream'],
  });
  stagingBucketEnsured = true;
}

function buildStagingPath(userId, uploadId, name) {
  return `${userId}/chunk-staging/${uploadId}/${name}`;
}

export const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB
export const MAX_CONCURRENT_STAGED_CHUNKS = 3; // ~15 MiB rolling window
export const TELEGRAM_PART_SIZE = 512 * 1024; // 512 KiB
export const MAX_TELEGRAM_BOT_FILE_BYTES = 4000 * TELEGRAM_PART_SIZE; // 1.953125 GiB (4000 x 512 KiB)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const activeSessions = new Map();

export const DEFAULT_WORKER_ID = `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

async function persistSessionManifest(session, db = supabaseAdmin) {
  await ensureChunkStagingBucket(db);
  const manifestPath = buildStagingPath(session.userId, session.uploadId, 'session.json');
  const payload = Buffer.from(
    JSON.stringify({
      uploadId: session.uploadId,
      userId: session.userId,
      fileName: session.fileName,
      mimeType: session.mimeType,
      fileSize: session.fileSize,
      chunkSize: session.chunkSize,
      totalChunks: session.totalChunks,
      receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
      stagedChunks: Array.from(session.stagedChunks || []).sort((a, b) => a - b),
      nextTelegramChunkIndex: Number(session.nextTelegramChunkIndex || 0),
    })
  );
  const { error } = await db.storage.from(CHUNK_STAGING_BUCKET).upload(manifestPath, payload, {
    contentType: 'application/octet-stream',
    upsert: true,
  });
  if (error) {
    throw new AppError(`Failed to persist upload checkpoint: ${error.message}`, 502, 'CHECKPOINT_PERSIST_FAILED');
  }
}

async function loadSession(uploadId, userId, db = supabaseAdmin, { bypassCache = false } = {}) {
  let session = bypassCache ? null : activeSessions.get(uploadId);
  if (!session) {
    try {
      const manifestPath = buildStagingPath(userId, uploadId, 'session.json');
      const { data, error } = await db.storage.from(CHUNK_STAGING_BUCKET).download(manifestPath);
      if (!error && data) {
        const parsed = JSON.parse(Buffer.from(await data.arrayBuffer()).toString('utf8'));
        session = {
          ...parsed,
          receivedChunks: new Set(parsed.receivedChunks || []),
          stagedChunks: new Set(parsed.stagedChunks || []),
          nextTelegramChunkIndex: Number(parsed.nextTelegramChunkIndex || 0),
        };
        activeSessions.set(uploadId, session);
      }
    } catch {
      session = null;
    }
  }
  if (!session || session.userId !== userId) {
    throw new AppError('Upload session not found.', 404, 'UPLOAD_SESSION_NOT_FOUND');
  }
  return session;
}

export async function recoverChunkedUploadSession(
  { userId, uploadId, workerId = DEFAULT_WORKER_ID },
  db = supabaseAdmin
) {
  const lease = await claimUploadLease({ jobId: uploadId, userId, workerId }, db);
  try {
    if (lease.status === 'completed') {
      return { status: 'completed', uploadId, mediaId: lease.media_id, fencingToken: lease.fencing_token };
    }
    const session = await loadSession(uploadId, userId, db, { bypassCache: true });
    return {
      status: lease.status,
      uploadId,
      fencingToken: lease.fencing_token,
      receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
      stagedChunks: Array.from(session.stagedChunks).sort((a, b) => a - b),
      nextTelegramChunkIndex: session.nextTelegramChunkIndex,
    };
  } finally {
    await releaseUploadLease({ jobId: uploadId, workerId, fencingToken: lease.fencing_token }, db).catch(() => {});
  }
}

function getSessionDir(uploadId) {
  if (!UUID_RE.test(String(uploadId || ''))) {
    throw new AppError('Invalid upload ID.', 400, 'INVALID_UPLOAD_ID');
  }
  return path.join(os.tmpdir(), 'cp-chunked-uploads', uploadId);
}

export async function initChunkedUpload({
  userId,
  userEmail,
  idempotencyKey,
  fileName,
  mimeType,
  fileSize,
  chunkSize = DEFAULT_CHUNK_SIZE,
  fileChecksum = null,
}) {
  if (!idempotencyKey || !UUID_RE.test(String(idempotencyKey))) {
    throw new AppError('Valid X-Idempotency-Key UUID is required.', 400, 'INVALID_IDEMPOTENCY_KEY');
  }
  const size = Number(fileSize);
  if (!Number.isInteger(size) || size <= 0) {
    throw new AppError('fileSize must be a positive integer.', 400, 'INVALID_FILE_SIZE');
  }
  if (size > MAX_TELEGRAM_BOT_FILE_BYTES) {
    throw new AppError(
      'File exceeds the 1.95 GiB (4000 x 512 KiB) Telegram bot MTProto limit.',
      413,
      'FILE_TOO_LARGE'
    );
  }
  const cSize = Number(chunkSize);
  if (!Number.isInteger(cSize) || cSize <= 0 || cSize > 25 * 1024 * 1024) {
    throw new AppError('Invalid chunkSize.', 400, 'INVALID_CHUNK_SIZE');
  }

  const totalChunks = Math.ceil(size / cSize);
  const checksum = fileChecksum || `pending:${idempotencyKey}`;
  const { action, job } = await createOrResumeJob({
    userId,
    userEmail,
    idempotencyKey: String(idempotencyKey),
    fileChecksum: checksum,
  });

  if (action === 'completed') {
    return { status: 'completed', uploadId: job.id, mediaId: job.media_id, totalChunks, receivedChunks: [] };
  }

  const dir = getSessionDir(job.id);
  await fs.mkdir(dir, { recursive: true });

  const session = activeSessions.get(job.id) || {
    uploadId: job.id,
    userId,
    fileName: String(fileName || 'upload.bin'),
    mimeType: String(mimeType || 'application/octet-stream'),
    fileSize: size,
    chunkSize: cSize,
    totalChunks,
    receivedChunks: new Set(),
    stagedChunks: new Set(),
    nextTelegramChunkIndex: 0,
  };
  activeSessions.set(job.id, session);
  await persistSessionManifest(session);

  return {
    status: 'uploading',
    uploadId: job.id,
    chunkSize: session.chunkSize,
    totalChunks: session.totalChunks,
    receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
  };
}

export async function receiveChunk({ userId, uploadId, chunkIndex, buffer }, deps = {}) {
  const workerId = deps.workerId || DEFAULT_WORKER_ID;
  const idx = Number(chunkIndex);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('Chunk payload is empty.', 400, 'EMPTY_CHUNK');
  }

  const lease = await claimUploadLease({ jobId: uploadId, userId, workerId });
  try {
    const session = await loadSession(uploadId, userId, supabaseAdmin, { bypassCache: true });
    if (!Number.isInteger(idx) || idx < 0 || idx >= session.totalChunks) {
      throw new AppError('Invalid chunkIndex.', 400, 'INVALID_CHUNK_INDEX');
    }

    await ensureChunkStagingBucket();
    const chunkPath = buildStagingPath(userId, uploadId, `part-${idx}.bin`);
    if (session.receivedChunks.has(idx)) {
      return {
        uploadId,
        chunkIndex: idx,
        duplicate: true,
        receivedCount: session.receivedChunks.size,
        totalChunks: session.totalChunks,
      };
    }

    if (session.stagedChunks && session.stagedChunks.size >= MAX_CONCURRENT_STAGED_CHUNKS) {
      throw new AppError(
        'Staging window full; retry after earlier chunks transfer.',
        429,
        'STAGING_WINDOW_FULL'
      );
    }

    const { error: upErr } = await supabaseAdmin.storage
      .from(CHUNK_STAGING_BUCKET)
      .upload(chunkPath, buffer, { contentType: 'application/octet-stream', upsert: true });
    if (upErr) {
      throw new AppError(`Failed to stage chunk: ${upErr.message}`, 502, 'STAGING_UPLOAD_FAILED');
    }
    session.receivedChunks.add(idx);
    if (session.stagedChunks) session.stagedChunks.add(idx);
    await assertValidFencingToken({ jobId: uploadId, workerId, fencingToken: lease.fencing_token });
    await persistSessionManifest(session);

    return {
      uploadId,
      chunkIndex: idx,
      duplicate: false,
      receivedCount: session.receivedChunks.size,
      totalChunks: session.totalChunks,
    };
  } finally {
    await releaseUploadLease({ jobId: uploadId, workerId, fencingToken: lease.fencing_token }).catch(() => {});
  }
}

export async function getChunkedUploadStatus({ userId, uploadId }) {
  const session = await loadSession(uploadId, userId);
  return {
    uploadId,
    fileSize: session.fileSize,
    chunkSize: session.chunkSize,
    totalChunks: session.totalChunks,
    receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
  };
}

export async function finalizeChunkedUpload({ userId, uploadId }, deps = {}) {
  const workerId = deps.workerId || DEFAULT_WORKER_ID;
  const lease = await claimUploadLease({ jobId: uploadId, userId, workerId });
  if (lease.status === 'completed') {
    await releaseUploadLease({ jobId: uploadId, workerId, fencingToken: lease.fencing_token }).catch(() => {});
    return { media: { id: lease.media_id }, duplicate: true };
  }

  let session;
  try {
    session = await loadSession(uploadId, userId);
    if (session.receivedChunks.size !== session.totalChunks) {
      throw new AppError(
        `Missing chunks: received ${session.receivedChunks.size} of ${session.totalChunks}.`,
        400,
        'INCOMPLETE_UPLOAD'
      );
    }
  } catch (err) {
    await releaseUploadLease({ jobId: uploadId, workerId, fencingToken: lease.fencing_token }).catch(() => {});
    throw err;
  }

  const dir = getSessionDir(uploadId);
  await fs.mkdir(dir, { recursive: true });
  const assembledPath = path.join(dir, 'assembled.bin');
  const hash = crypto.createHash('sha256');
  let totalBytes = 0;

  const outStream = createWriteStream(assembledPath);
  try {
    for (let i = 0; i < session.totalChunks; i += 1) {
      const partPath = buildStagingPath(userId, uploadId, `part-${i}.bin`);
      const { data, error: dlErr } = await supabaseAdmin.storage
        .from(CHUNK_STAGING_BUCKET)
        .download(partPath);
      if (dlErr || !data) {
        throw new AppError(`Missing staged chunk ${i}.`, 400, 'MISSING_STAGED_CHUNK');
      }
      const chunkBuf = Buffer.from(await data.arrayBuffer());
      hash.update(chunkBuf);
      totalBytes += chunkBuf.length;
      outStream.write(chunkBuf);
    }
    await new Promise((resolve) => outStream.end(resolve));

    if (totalBytes !== session.fileSize) {
      throw new AppError('Assembled file size mismatch.', 400, 'FILE_SIZE_MISMATCH');
    }

    const fencing = { workerId, fencingToken: lease.fencing_token };
    const sha256 = hash.digest('hex');
    await assertValidFencingToken({ jobId: uploadId, workerId, fencingToken: lease.fencing_token });
    await transitionJobStatus(uploadId, 'pending', 'uploading', {}, supabaseAdmin, fencing);

    const uploadFn = deps.uploadFileToTelegram || uploadFileToTelegram;
    const tgRes = await uploadFn({
      filePath: assembledPath,
      originalFilename: session.fileName,
      mimeType: session.mimeType,
    });

    await assertValidFencingToken({ jobId: uploadId, workerId, fencingToken: lease.fencing_token });
    await persistTelegramReferences(
      uploadId,
      'uploading',
      {
        telegramChannelId: tgRes.telegramChannelId,
        telegramMessageId: tgRes.telegramMessageId,
      },
      supabaseAdmin,
      fencing
    );

    const mediaType = session.mimeType.startsWith('video/') ? 'video' : 'photo';
    const media = await createMediaRecord({
      userId,
      fileName: session.fileName,
      mediaType,
      mimeType: session.mimeType,
      fileSize: totalBytes,
      fileExtension: path.extname(session.fileName).replace('.', '') || 'bin',
      fileChecksum: sha256,
      telegramChannelId: tgRes.telegramChannelId,
      telegramMessageId: tgRes.telegramMessageId,
      telegramFileId: tgRes.telegramFileId,
    }).catch(async (err) => {
      await markCompensationPending(uploadId, err.message, supabaseAdmin, fencing).catch(() => {});
      throw err;
    });

    await markJobCompleted(uploadId, media.id, supabaseAdmin, fencing);

    // Non-blocking thumbnail generation
    generateAndUploadMediaThumbnail({
      userId,
      mediaId: media.id,
      buffer: totalBytes <= 50 * 1024 * 1024 ? await fs.readFile(assembledPath) : null,
      mimeType: session.mimeType,
    }).catch(() => {});

    activeSessions.delete(uploadId);
    return { media, sha256, fileSize: totalBytes };
  } finally {
    const stagingPaths = [buildStagingPath(userId, uploadId, 'session.json')];
    for (let i = 0; i < session.totalChunks; i += 1) {
      stagingPaths.push(buildStagingPath(userId, uploadId, `part-${i}.bin`));
    }
    await supabaseAdmin.storage.from(CHUNK_STAGING_BUCKET).remove(stagingPaths).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    await releaseUploadLease({ jobId: uploadId, workerId, fencingToken: lease.fencing_token }).catch(() => {});
  }
}
