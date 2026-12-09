import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { supabaseAdmin } from '../config/supabase.js';

const execFileAsync = promisify(execFile);

export const THUMBNAIL_BUCKET = 'cloud-photos-thumbnails';

let bucketEnsured = false;

export async function ensureThumbnailBucket(db = supabaseAdmin) {
  if (bucketEnsured) return;
  const { data: buckets, error } = await db.storage.listBuckets();
  if (!error && Array.isArray(buckets) && buckets.some((b) => b.name === THUMBNAIL_BUCKET)) {
    bucketEnsured = true;
    return;
  }
  await db.storage.createBucket(THUMBNAIL_BUCKET, {
    public: false,
    fileSizeLimit: 2 * 1024 * 1024,
    allowedMimeTypes: ['image/webp', 'image/jpeg', 'image/png'],
  });
  bucketEnsured = true;
}

export function buildMediaThumbnailPath(userId, mediaId) {
  return `${userId}/${mediaId}/thumbnail.webp`;
}

export function buildPersonAvatarPath(userId, personId, faceId) {
  return `${userId}/avatars/${personId}_${faceId}.webp`;
}

export async function generateWebpThumbnail(buffer) {
  return sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

export async function extractVideoFrameBuffer(videoBuffer, { ffmpegBin = ffmpegPath } = {}) {
  if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
    throw new Error('Video buffer is empty.');
  }
  if (!ffmpegBin) {
    throw new Error('FFmpeg binary is not available.');
  }

  const id = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `cp-vid-${id}.tmp`);
  const outPath = path.join(os.tmpdir(), `cp-frame-${id}.png`);

  try {
    await fs.writeFile(inPath, videoBuffer);
    await execFileAsync(
      ffmpegBin,
      ['-y', '-ss', '00:00:00', '-i', inPath, '-vframes', '1', '-f', 'image2', '-vcodec', 'png', outPath],
      { timeout: 15000 }
    );
    return await fs.readFile(outPath);
  } finally {
    await fs.unlink(inPath).catch(() => {});
    await fs.unlink(outPath).catch(() => {});
  }
}

export async function generateAndUploadMediaThumbnail(
  { userId, mediaId, buffer, mimeType },
  db = supabaseAdmin,
  deps = {}
) {
  const mime = String(mimeType || '');
  const isImage = mime.startsWith('image/');
  const isVideo = mime.startsWith('video/');
  if (!userId || !mediaId || !buffer || (!isImage && !isVideo)) {
    return null;
  }

  await ensureThumbnailBucket(db);
  const sourceImageBuffer = isVideo
    ? await (deps.extractVideoFrameBuffer || extractVideoFrameBuffer)(buffer)
    : buffer;
  const webpBuffer = await generateWebpThumbnail(sourceImageBuffer);
  const objectPath = buildMediaThumbnailPath(userId, mediaId);

  const { error: uploadErr } = await db.storage
    .from(THUMBNAIL_BUCKET)
    .upload(objectPath, webpBuffer, {
      contentType: 'image/webp',
      upsert: true,
    });

  if (uploadErr) {
    throw new Error(`Thumbnail storage upload failed: ${uploadErr.message}`);
  }

  await db
    .from('media')
    .update({
      thumbnail_path: objectPath,
      thumbnail_status: 'ready',
      thumbnail_updated_at: new Date().toISOString(),
    })
    .eq('id', mediaId)
    .eq('user_id', userId);

  return objectPath;
}

export async function downloadStorageObject(objectPath, db = supabaseAdmin) {
  if (!objectPath) return null;
  const { data, error } = await db.storage.from(THUMBNAIL_BUCKET).download(objectPath);
  if (error || !data) return null;
  const arrayBuf = await data.arrayBuffer();
  return Buffer.from(arrayBuf);
}

export async function uploadStorageObject(objectPath, buffer, db = supabaseAdmin) {
  await ensureThumbnailBucket(db);
  const { error } = await db.storage
    .from(THUMBNAIL_BUCKET)
    .upload(objectPath, buffer, { contentType: 'image/webp', upsert: true });
  return !error;
}
