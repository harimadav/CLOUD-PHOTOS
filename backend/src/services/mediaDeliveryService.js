import { supabaseAdmin } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { retrieveMediaFromTelegram, TelegramRetrievalError } from '../integrations/telegram/telegramMediaRetrievalService.js';
import { retrieveTelegramByteRange } from '../integrations/telegram/telegramRangeRetrieval.js';
import { getMediaEncryptionMetadata } from './mediaEncryptionMetadataService.js';
import { unwrapDek } from '../crypto/keyManagement.js';
import {
  CPENC1_HEADER_SIZE,
  CPENC1_BLOCK_SIZE,
  decryptBuffer,
  verifyManifest,
  decryptBlock,
  getEncryptedBlockLength,
  mapPlaintextRangeToEncrypted,
} from '../crypto/cpenc1.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_CONCURRENT_DOWNLOADS = 2;
let activeDownloads = 0;
const downloadQueue = [];

function enqueueDownload(task) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      activeDownloads += 1;
      try {
        resolve(await task());
      } catch (err) {
        reject(err);
      } finally {
        activeDownloads = Math.max(0, activeDownloads - 1);
        if (downloadQueue.length > 0) {
          const next = downloadQueue.shift();
          next();
        }
      }
    };

    if (activeDownloads < MAX_CONCURRENT_DOWNLOADS) {
      run();
    } else {
      downloadQueue.push(run);
    }
  });
}

export function sanitizeFilenameForHeader(filename) {
  const base = String(filename || 'download')
    .replace(/[\r\n"\\/]/g, '_')
    .trim();
  return base || 'download';
}

export async function getTrustedMediaForDelivery({ userId, mediaId }, db = supabaseAdmin) {
  if (!UUID_REGEX.test(String(mediaId || ''))) {
    throw new AppError('Invalid media ID.', 400, 'INVALID_MEDIA_ID');
  }

  const { data, error } = await db
    .from('media')
    .select('id, user_id, file_name, media_type, mime_type, file_size, telegram_channel_id, telegram_message_id, status, is_encrypted')
    .eq('id', mediaId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new AppError('Failed to retrieve media record.', 500, 'DB_ERROR');
  }
  if (!data || !['active', 'trashed'].includes(data.status)) {
    throw new AppError('Media not found.', 404, 'MEDIA_NOT_FOUND');
  }

  return data;
}

export async function fetchMediaBytesForUser({ userId, mediaId }, deps = {}) {
  const db = deps.db || supabaseAdmin;
  const media = await getTrustedMediaForDelivery({ userId, mediaId }, db);

  return enqueueDownload(async () => {
    try {
      const retrieveFn = deps.retrieveMediaFromTelegram || retrieveMediaFromTelegram;

      if (!media.is_encrypted) {
        const { buffer } = await retrieveFn({
          telegramChannelId: media.telegram_channel_id,
          telegramMessageId: media.telegram_message_id,
          expectedFileSize: media.file_size,
        });
        return { media, buffer };
      }

      const getEncMetaFn = deps.getMediaEncryptionMetadata || getMediaEncryptionMetadata;
      const encMeta = await getEncMetaFn({ userId, mediaId }, db);

      const unwrapFn = deps.unwrapDek || unwrapDek;
      const dek = unwrapFn({
        wrappedDek: encMeta.wrappedDek,
        userId,
        mediaId,
        kekVersion: encMeta.kekVersion,
        envSource: deps.envSource,
      });

      try {
        const { buffer: encryptedBuffer } = await retrieveFn({
          telegramChannelId: media.telegram_channel_id,
          telegramMessageId: media.telegram_message_id,
          expectedFileSize: null,
        });

        const decryptFn = deps.decryptBuffer || decryptBuffer;
        const plaintextBuffer = decryptFn({
          encrypted: encryptedBuffer,
          dek,
          userId,
          mediaId,
        });

        return { media, buffer: plaintextBuffer };
      } finally {
        dek.fill(0);
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof TelegramRetrievalError) {
        const status = err.code === 'TELEGRAM_FLOOD_WAIT' ? 429 : err.code === 'TELEGRAM_MESSAGE_NOT_FOUND' ? 404 : 502;
        throw new AppError(err.message, status, err.code);
      }
      throw new AppError('Failed to retrieve media.', 502, 'TELEGRAM_DOWNLOAD_FAILED');
    }
  });
}

export function parseHttpRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader) {
    return { isRange: false, start: 0, end: totalSize - 1 };
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match) {
    throw new AppError('Malformed Range header.', 416, 'RANGE_NOT_SATISFIABLE');
  }
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) {
    throw new AppError('Empty Range header.', 416, 'RANGE_NOT_SATISFIABLE');
  }

  let start;
  let end;
  if (!startStr) {
    // Suffix range: bytes=-N
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) {
      throw new AppError('Invalid suffix range.', 416, 'RANGE_NOT_SATISFIABLE');
    }
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalSize - 1;
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalSize || end < start) {
    throw new AppError('Range not satisfiable.', 416, 'RANGE_NOT_SATISFIABLE');
  }
  end = Math.min(end, totalSize - 1);
  return { isRange: true, start, end };
}

export async function prepareEncryptedMediaRange(
  { userId, mediaId, rangeHeader, signal },
  deps = {}
) {
  const db = deps.db || supabaseAdmin;
  const media = await getTrustedMediaForDelivery({ userId, mediaId }, db);
  if (!media.is_encrypted) {
    return { isEncrypted: false, media };
  }

  const getEncMetaFn = deps.getMediaEncryptionMetadata || getMediaEncryptionMetadata;
  const encMeta = await getEncMetaFn({ userId, mediaId }, db);
  const unwrapFn = deps.unwrapDek || unwrapDek;
  const dek = unwrapFn({
    wrappedDek: encMeta.wrappedDek,
    userId,
    mediaId,
    kekVersion: encMeta.kekVersion,
    envSource: deps.envSource,
  });

  const rangeFn = deps.retrieveTelegramByteRange || retrieveTelegramByteRange;
  const headerBuf = await rangeFn({
    telegramChannelId: media.telegram_channel_id,
    telegramMessageId: media.telegram_message_id,
    offset: 0,
    limit: CPENC1_HEADER_SIZE,
    signal,
  });

  const manifest = verifyManifest({ headerBuf, dek, userId, mediaId });
  const plaintextSize = manifest.plaintextSize;

  let parsedRange;
  try {
    parsedRange = parseHttpRangeHeader(rangeHeader, plaintextSize);
  } catch (err) {
    err.plaintextSize = plaintextSize;
    throw err;
  }

  const { firstBlock, lastBlock, encryptedOffset, encryptedLength } = mapPlaintextRangeToEncrypted({
    start: parsedRange.start,
    end: parsedRange.end,
    plaintextSize,
    blockSize: manifest.blockSize,
  });

  async function* streamPlaintextChunks() {
    try {
      const encData = await rangeFn({
        telegramChannelId: media.telegram_channel_id,
        telegramMessageId: media.telegram_message_id,
        offset: encryptedOffset,
        limit: encryptedLength,
        signal,
      });

      let cursor = 0;
      for (let blockIdx = firstBlock; blockIdx <= lastBlock; blockIdx += 1) {
        if (signal?.aborted) return;
        const encLen = getEncryptedBlockLength(plaintextSize, blockIdx, manifest.blockSize);
        const encBlock = encData.subarray(cursor, cursor + encLen);
        cursor += encLen;

        const plainBlock = decryptBlock({
          dek,
          userId,
          mediaId,
          noncePrefix: manifest.noncePrefix,
          blockIndex: blockIdx,
          encryptedBlock: encBlock,
          plaintextSize,
          formatVersion: manifest.formatVersion,
        });

        const blockStartByte = blockIdx * CPENC1_BLOCK_SIZE;
        const sliceStart = Math.max(0, parsedRange.start - blockStartByte);
        const sliceEnd = Math.min(plainBlock.length, parsedRange.end - blockStartByte + 1);
        if (sliceEnd > sliceStart) {
          yield plainBlock.subarray(sliceStart, sliceEnd);
        }
      }
    } finally {
      dek.fill(0);
    }
  }

  return {
    isEncrypted: true,
    media,
    plaintextSize,
    isRange: parsedRange.isRange,
    start: parsedRange.start,
    end: parsedRange.end,
    contentLength: parsedRange.end - parsedRange.start + 1,
    streamPlaintextChunks,
  };
}
