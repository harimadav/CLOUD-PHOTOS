import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { getTelegramConfig } from './telegramClient.js';
import {
  getTelegramClient,
  getRemainingFloodWaitSeconds,
  recordFloodWait,
} from './telegramClientManager.js';

export class TelegramUploadError extends Error {
  constructor(message, { code, outcome = 'DEFINITELY_FAILED', retryAfterSeconds = null } = {}) {
    super(message);
    this.name = 'TelegramUploadError';
    this.code = code || 'TELEGRAM_UPLOAD_FAILED';
    this.outcome = outcome; // 'REJECTED_BEFORE_UPLOAD' | 'DEFINITELY_FAILED' | 'OUTCOME_UNKNOWN'
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function classifyTelegramError(err) {
  if (err instanceof TelegramUploadError) return err;

  const msg = String(err?.message || '');
  const floodMatch = msg.match(/FLOOD_WAIT_(\d+)/i) || (err?.seconds ? [null, err.seconds] : null);
  if (floodMatch) {
    const seconds = Number(floodMatch[1]);
    recordFloodWait(seconds);
    return new TelegramUploadError(`Telegram rate limit: wait ${seconds}s`, {
      code: 'TELEGRAM_FLOOD_WAIT',
      outcome: 'REJECTED_BEFORE_UPLOAD',
      retryAfterSeconds: Number.isFinite(seconds) ? seconds : null,
    });
  }

  if (/AUTH_KEY|BOT_METHOD_INVALID|UNAUTHORIZED/i.test(msg)) {
    return new TelegramUploadError('Telegram authentication failed.', {
      code: 'TELEGRAM_AUTH_FAILED',
      outcome: 'REJECTED_BEFORE_UPLOAD',
    });
  }

  if (/CHAT_WRITE_FORBIDDEN|CHANNEL_PRIVATE|USER_BANNED_IN_CHANNEL/i.test(msg)) {
    return new TelegramUploadError('Telegram channel permission denied.', {
      code: 'TELEGRAM_PERMISSION_DENIED',
      outcome: 'REJECTED_BEFORE_UPLOAD',
    });
  }

  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED|TIMEOUT|Not connected/i.test(msg)) {
    return new TelegramUploadError('Telegram connection interrupted; upload outcome unknown.', {
      code: 'TELEGRAM_OUTCOME_UNKNOWN',
      outcome: 'OUTCOME_UNKNOWN',
    });
  }

  return new TelegramUploadError('Telegram upload failed.', {
    code: 'TELEGRAM_UPLOAD_FAILED',
    outcome: 'DEFINITELY_FAILED',
  });
}

export async function uploadFileToTelegram(
  { filePath, originalFilename, onProgress },
  deps = {}
) {
  if (!filePath || !originalFilename) {
    throw new TelegramUploadError('filePath and originalFilename are required.', {
      code: 'INVALID_UPLOAD_ARGS',
      outcome: 'REJECTED_BEFORE_UPLOAD',
    });
  }

  try {
    await fs.access(filePath, fsConstants.R_OK);
  } catch {
    throw new TelegramUploadError('Temporary file is missing or unreadable.', {
      code: 'TEMP_FILE_UNREADABLE',
      outcome: 'REJECTED_BEFORE_UPLOAD',
    });
  }

  const remainingFlood = getRemainingFloodWaitSeconds();
  if (remainingFlood > 0) {
    throw new TelegramUploadError(`Telegram rate limit: wait ${remainingFlood}s`, {
      code: 'TELEGRAM_FLOOD_WAIT',
      outcome: 'REJECTED_BEFORE_UPLOAD',
      retryAfterSeconds: remainingFlood,
    });
  }

  const getConfig = deps.getTelegramConfig || getTelegramConfig;
  const usingInjectedClient = typeof deps.createTelegramClient === 'function';
  const getClient = usingInjectedClient ? deps.createTelegramClient : getTelegramClient;

  const { channelId } = getConfig();
  let client;

  try {
    client = await getClient();
    const entity = await client.getEntity(channelId);
    const sentMsg = await client.sendFile(entity, {
      file: filePath,
      forceDocument: true,
      caption: originalFilename,
      progressCallback: typeof onProgress === 'function' ? onProgress : undefined,
    });

    if (!sentMsg?.id) {
      throw new TelegramUploadError('Invalid Telegram response: missing message ID.', {
        code: 'TELEGRAM_INVALID_RESPONSE',
        outcome: 'OUTCOME_UNKNOWN',
      });
    }

    const resolvedChannelId = String(sentMsg.peerId?.channelId || entity?.id || channelId);
    const resolvedMessageId = String(sentMsg.id);

    return {
      telegramChannelId: resolvedChannelId,
      telegramMessageId: resolvedMessageId,
      originalFilename,
    };
  } catch (err) {
    throw classifyTelegramError(err);
  } finally {
    if (usingInjectedClient && typeof client?.disconnect === 'function') {
      await client.disconnect().catch(() => {});
    }
  }
}
