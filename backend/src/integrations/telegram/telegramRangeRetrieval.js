import { getTelegramClient } from './telegramClientManager.js';
import { TelegramRetrievalError } from './telegramMediaRetrievalService.js';

export const TELEGRAM_RANGE_REQUEST_SIZE = 512 * 1024; // 512 KiB

/**
 * Retrieve an exact byte slice [offset, offset + limit) from a Telegram message
 * using teleproto's iterDownload({ offset, limit, requestSize, signal }).
 */
export async function retrieveTelegramByteRange({
  telegramChannelId,
  telegramMessageId,
  offset,
  limit,
  signal,
  requestSize = TELEGRAM_RANGE_REQUEST_SIZE,
}) {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit <= 0) {
    throw new TelegramRetrievalError('Invalid Telegram byte range.', 'TELEGRAM_INVALID_RANGE');
  }

  const client = await getTelegramClient();
  const channelId = Number(telegramChannelId);
  const messageId = Number(telegramMessageId);
  const messages = await client.getMessages(channelId, { ids: [messageId] });
  const message = messages?.[0];
  if (!message || !message.media) {
    throw new TelegramRetrievalError('Telegram message or media not found.', 'TELEGRAM_MESSAGE_NOT_FOUND');
  }

  const chunks = [];
  let collected = 0;
  for await (const chunk of client.iterDownload(message.media, {
    offset,
    limit,
    requestSize,
    signal,
  })) {
    if (signal?.aborted) break;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const remaining = limit - collected;
    const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
    chunks.push(slice);
    collected += slice.length;
    if (collected >= limit) break;
  }

  const result = Buffer.concat(chunks);
  if (result.length < limit) {
    throw new TelegramRetrievalError(
      `Truncated Telegram range: expected ${limit} bytes, got ${result.length}.`,
      'TELEGRAM_TRUNCATED_RANGE'
    );
  }
  return result;
}
