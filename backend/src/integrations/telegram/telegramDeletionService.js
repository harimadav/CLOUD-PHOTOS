import {
  getTelegramClient,
  normalizeTelegramChannelId,
  recordFloodWait,
  getRemainingFloodWaitSeconds,
} from './telegramClientManager.js';

export class TelegramDeletionError extends Error {
  constructor(message, { code = 'TELEGRAM_DELETE_FAILED', retryAfterSeconds = null } = {}) {
    super(message);
    this.name = 'TelegramDeletionError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function deleteTelegramMessage(
  { telegramChannelId, telegramMessageId },
  deps = {}
) {
  const numericMsgId = Number(telegramMessageId);
  if (!telegramChannelId || !Number.isInteger(numericMsgId) || numericMsgId <= 0) {
    return { deleted: true, alreadyMissing: true };
  }

  const remainingFlood = getRemainingFloodWaitSeconds();
  if (remainingFlood > 0) {
    throw new TelegramDeletionError(`Telegram rate limit: wait ${remainingFlood}s`, {
      code: 'TELEGRAM_FLOOD_WAIT',
      retryAfterSeconds: remainingFlood,
    });
  }

  const getClient = deps.getTelegramClient || getTelegramClient;
  const normalizedChannelId = normalizeTelegramChannelId(telegramChannelId);

  try {
    const client = await getClient();
    const entity = await client.getEntity(normalizedChannelId);
    await client.deleteMessages(entity, [numericMsgId], { revoke: true });
    return { deleted: true, alreadyMissing: false };
  } catch (err) {
    const msg = String(err?.message || '');
    if (/MESSAGE_ID_INVALID|MSG_ID_INVALID|MESSAGE_DELETE_FORBIDDEN/i.test(msg)) {
      return { deleted: true, alreadyMissing: true };
    }

    const floodMatch = msg.match(/FLOOD_WAIT_(\d+)/i) || (err?.seconds ? [null, err.seconds] : null);
    if (floodMatch) {
      const seconds = Number(floodMatch[1]);
      recordFloodWait(seconds);
      throw new TelegramDeletionError(`Telegram rate limit: wait ${seconds}s`, {
        code: 'TELEGRAM_FLOOD_WAIT',
        retryAfterSeconds: Number.isFinite(seconds) ? seconds : null,
      });
    }

    throw new TelegramDeletionError('Failed to delete media from Telegram.', {
      code: 'TELEGRAM_DELETE_FAILED',
    });
  }
}
