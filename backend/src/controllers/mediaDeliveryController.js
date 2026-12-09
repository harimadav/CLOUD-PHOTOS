import { createRequire } from 'node:module';
import { AppError } from '../utils/AppError.js';

const require = createRequire(import.meta.url);
const archiver = require('archiver');
import {
  fetchMediaBytesForUser,
  getTrustedMediaForDelivery,
  prepareEncryptedMediaRange,
  sanitizeFilenameForHeader,
} from '../services/mediaDeliveryService.js';
import {
  getStreamCookieName,
  issueStreamSessionToken,
  STREAM_SESSION_TTL_SECONDS,
} from '../services/streamSessionService.js';
import { env } from '../config/env.js';
import { thumbnailCache } from '../services/thumbnailCache.js';
import {
  buildMediaThumbnailPath,
  downloadStorageObject,
} from '../services/thumbnailStorageService.js';

export async function issueStreamSession(req, res, next) {
  try {
    const origin = req.headers.origin;
    if (origin && origin !== env.frontendUrl) {
      return next(new AppError('Invalid request origin.', 403, 'INVALID_ORIGIN'));
    }

    const media = await getTrustedMediaForDelivery({
      userId: req.user.id,
      mediaId: req.params.id,
    });

    if (media.media_type !== 'video') {
      return next(new AppError('Stream sessions are only supported for videos.', 400, 'UNSUPPORTED_STREAM_MEDIA'));
    }

    const { token, expiresAt } = issueStreamSessionToken({
      userId: req.user.id,
      mediaId: media.id,
    });

    res.cookie(getStreamCookieName(media.id), token, {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: env.isProduction ? 'none' : 'lax',
      path: `/api/media/${media.id}/content`,
      maxAge: STREAM_SESSION_TTL_SECONDS * 1000,
    });

    return res.status(200).json({ status: 'ok', data: { expiresAt } });
  } catch (err) {
    return next(err);
  }
}

export async function getMediaContent(req, res, next) {
  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', onClose);

  try {
    const rangeCtx = await prepareEncryptedMediaRange({
      userId: req.user.id,
      mediaId: req.params.id,
      rangeHeader: req.headers.range || null,
      signal: abortController.signal,
    });

    if (rangeCtx.isEncrypted && (req.headers.range || rangeCtx.media.media_type === 'video')) {
      const safeName = sanitizeFilenameForHeader(rangeCtx.media.file_name);
      res.setHeader('Content-Type', rangeCtx.media.mime_type);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(rangeCtx.contentLength));
      if (rangeCtx.isRange) {
        res.setHeader('Content-Range', `bytes ${rangeCtx.start}-${rangeCtx.end}/${rangeCtx.plaintextSize}`);
      }
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(rangeCtx.isRange ? 206 : 200);

      for await (const chunk of rangeCtx.streamPlaintextChunks()) {
        if (abortController.signal.aborted) break;
        res.write(chunk);
      }
      return res.end();
    }

    const { media, buffer } = await thumbnailCache.getOrFetch(
      req.user.id,
      req.params.id,
      () =>
        fetchMediaBytesForUser({
          userId: req.user.id,
          mediaId: req.params.id,
        })
    );

    const safeName = sanitizeFilenameForHeader(media.file_name);
    res.setHeader('Content-Type', media.mime_type);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', media.is_encrypted ? 'private, no-store' : 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch (err) {
    if (err?.statusCode === 416 && err?.plaintextSize) {
      res.setHeader('Content-Range', `bytes */${err.plaintextSize}`);
    }
    if (err?.code === 'TELEGRAM_FLOOD_WAIT' && err?.retryAfterSeconds) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    if (res.headersSent) {
      res.destroy();
      return undefined;
    }
    return next(err);
  } finally {
    res.off('close', onClose);
  }
}

export async function downloadMedia(req, res, next) {
  try {
    const { media, buffer } = await thumbnailCache.getOrFetch(
      req.user.id,
      req.params.id,
      () =>
        fetchMediaBytesForUser({
          userId: req.user.id,
          mediaId: req.params.id,
        })
    );

    const safeName = sanitizeFilenameForHeader(media.file_name);
    res.setHeader('Content-Type', media.mime_type);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch (err) {
    if (err?.statusCode === 416 && err?.plaintextSize) {
      res.setHeader('Content-Range', `bytes */${err.plaintextSize}`);
    }
    if (err?.code === 'TELEGRAM_FLOOD_WAIT' && err?.retryAfterSeconds) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    if (res.headersSent) {
      res.destroy();
      return undefined;
    }
    return next(err);
  }
}

export async function getMediaThumbnail(req, res, next) {
  try {
    const mediaRecord = await getTrustedMediaForDelivery({
      userId: req.user.id,
      mediaId: req.params.id,
    });

    if (mediaRecord.media_type === 'video') {
      return next(new AppError('Video thumbnails are not yet supported.', 415, 'UNSUPPORTED_THUMBNAIL'));
    }

    const storedThumb = await downloadStorageObject(
      buildMediaThumbnailPath(req.user.id, mediaRecord.id)
    ).catch(() => null);

    if (storedThumb) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Content-Length', String(storedThumb.length));
      res.setHeader('Cache-Control', 'private, max-age=86400');
      return res.status(200).send(storedThumb);
    }

    const { media, buffer } = await thumbnailCache.getOrFetch(
      req.user.id,
      req.params.id,
      () =>
        fetchMediaBytesForUser({
          userId: req.user.id,
          mediaId: req.params.id,
        })
    );

    const safeName = sanitizeFilenameForHeader(media.file_name);
    res.setHeader('Content-Type', media.mime_type);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', media.is_encrypted ? 'private, no-store' : 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(buffer);
  } catch (err) {
    if (err?.statusCode === 416 && err?.plaintextSize) {
      res.setHeader('Content-Range', `bytes */${err.plaintextSize}`);
    }
    if (err?.code === 'TELEGRAM_FLOOD_WAIT' && err?.retryAfterSeconds) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    if (res.headersSent) {
      res.destroy();
      return undefined;
    }
    return next(err);
  }
}


export async function bulkDownloadMedia(req, res, next) {
  try {
    const rawIds = req.body?.mediaIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      throw new AppError('mediaIds must be a non-empty array.', 400, 'INVALID_BULK_IDS');
    }
    const uniqueIds = [...new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw new AppError('mediaIds must contain at least one valid ID.', 400, 'INVALID_BULK_IDS');
    }
    if (uniqueIds.length > 50) {
      throw new AppError('Cannot download more than 50 items at once.', 400, 'BULK_LIMIT_EXCEEDED');
    }

    const entries = [];
    const usedNames = new Map();
    for (const mediaId of uniqueIds) {
      const { media, buffer } = await fetchMediaBytesForUser({
        userId: req.user.id,
        mediaId,
      });
      const baseName = sanitizeFilenameForHeader(media.file_name);
      const count = usedNames.get(baseName) || 0;
      usedNames.set(baseName, count + 1);
      const entryName =
        count === 0
          ? baseName
          : baseName.replace(/(\.[^.]+)?$/, (ext) => ` (${count})${ext}`);
      entries.push({ name: entryName, buffer });
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="cloud-photos-selection.zip"');
    res.setHeader('Cache-Control', 'no-store');

    const archive = archiver('zip', { zlib: { level: 5 } });
    archive.on('error', (err) => next(err));
    archive.pipe(res);
    for (const entry of entries) {
      archive.append(entry.buffer, { name: entry.name });
    }
    await archive.finalize();
    return undefined;
  } catch (err) {
    return next(err);
  }
}
