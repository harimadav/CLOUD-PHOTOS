import { getTelegramConfig } from './telegramClient.js';
import {
  getTelegramClient,
  normalizeTelegramChannelId,
  recordFloodWait,
  getRemainingFloodWaitSeconds,
} from './telegramClientManager.js';

const MAX_ENTITY_CACHE = 20;
const entityCache = new Map();
const entityInFlight = new Map();

export function _clearEntityCacheForTest() {
  entityCache.clear();
  entityInFlight.clear();
}

export class TelegramRetrievalError extends Error {
  constructor(message, { code = 'TELEGRAM_DOWNLOAD_FAILED', retryAfterSeconds = null } = {}) {
    super(message);
    this.name = 'TelegramRetrievalError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function classifyRetrievalError(err) {
  if (err instanceof TelegramRetrievalError) return err;

  const msg = String(err?.message || '');
  const floodMatch = msg.match(/FLOOD_WAIT_(\d+)/i) || (err?.seconds ? [null, err.seconds] : null);
  if (floodMatch) {
    const seconds = Number(floodMatch[1]);
    recordFloodWait(seconds);
    return new TelegramRetrievalError(`Telegram rate limit: wait ${seconds}s`, {
      code: 'TELEGRAM_FLOOD_WAIT',
      retryAfterSeconds: Number.isFinite(seconds) ? seconds : null,
    });
  }

  if (/AUTH_KEY|BOT_METHOD_INVALID|UNAUTHORIZED/i.test(msg)) {
    return new TelegramRetrievalError('Telegram authentication failed.', {
      code: 'TELEGRAM_UNAUTHORIZED',
    });
  }

  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED|TIMEOUT|Not connected/i.test(msg)) {
    return new TelegramRetrievalError('Telegram connection failed.', {
      code: 'TELEGRAM_CONNECTION_ERROR',
    });
  }

  return new TelegramRetrievalError('Telegram media download failed.', {
    code: 'TELEGRAM_DOWNLOAD_FAILED',
  });
}

export async function retrieveMediaFromTelegram(
  { telegramChannelId, telegramMessageId, expectedFileSize },
  deps = {}
) {
  const numericMsgId = Number(telegramMessageId);
  if (!telegramChannelId || !Number.isInteger(numericMsgId) || numericMsgId <= 0) {
    throw new TelegramRetrievalError('Invalid Telegram channel or message reference.', {
      code: 'TELEGRAM_MESSAGE_NOT_FOUND',
    });
  }

  const remainingFlood = getRemainingFloodWaitSeconds();
  if (remainingFlood > 0) {
    throw new TelegramRetrievalError(`Telegram rate limit: wait ${remainingFlood}s`, {
      code: 'TELEGRAM_FLOOD_WAIT',
      retryAfterSeconds: remainingFlood,
    });
  }

  const getConfig = deps.getTelegramConfig || getTelegramConfig;
  const usingInjectedClient = typeof deps.createTelegramClient === 'function';
  const getClient = usingInjectedClient ? deps.createTelegramClient : getTelegramClient;

  getConfig();
  const normalizedChannelId = normalizeTelegramChannelId(telegramChannelId);

  let client;
  try {
    client = await getClient();

    let entity;
    if (!usingInjectedClient && entityCache.has(normalizedChannelId)) {
      entity = entityCache.get(normalizedChannelId);
    } else if (!usingInjectedClient && entityInFlight.has(normalizedChannelId)) {
      entity = await entityInFlight.get(normalizedChannelId);
    } else {
      const lookupPromise = client.getEntity(normalizedChannelId);
      if (!usingInjectedClient) {
        entityInFlight.set(normalizedChannelId, lookupPromise);
      }
      try {
        entity = await lookupPromise;
        if (!usingInjectedClient && entity) {
          if (entityCache.size >= MAX_ENTITY_CACHE) {
            const oldestKey = entityCache.keys().next().value;
            entityCache.delete(oldestKey);
          }
          entityCache.set(normalizedChannelId, entity);
        }
      } finally {
        if (!usingInjectedClient) {
          entityInFlight.delete(normalizedChannelId);
        }
      }
    }

    const messages = await client.getMessages(entity, { ids: [numericMsgId] });
    const message = messages?.[0];

    if (!message) {
      throw new TelegramRetrievalError('Telegram message not found.', {
        code: 'TELEGRAM_MESSAGE_NOT_FOUND',
      });
    }

    if (!message.media) {
      throw new TelegramRetrievalError('Telegram message contains no media.', {
        code: 'TELEGRAM_MEDIA_NOT_FOUND',
      });
    }

    const buffer = await client.downloadMedia(message);
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new TelegramRetrievalError('Downloaded media is empty.', {
        code: 'TELEGRAM_DOWNLOAD_FAILED',
      });
    }

    if (expectedFileSize && buffer.length !== Number(expectedFileSize)) {
      throw new TelegramRetrievalError('Downloaded file size does not match metadata.', {
        code: 'MEDIA_SIZE_MISMATCH',
      });
    }

    return {
      buffer,
      size: buffer.length,
    };
  } catch (err) {
    throw classifyRetrievalError(err);
  } finally {
    if (usingInjectedClient && typeof client?.disconnect === 'function') {
      await client.disconnect().catch(() => {});
    }
  }
}
