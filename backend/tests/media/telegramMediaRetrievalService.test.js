import test from 'node:test';
import assert from 'node:assert/strict';
import {
  retrieveMediaFromTelegram,
  classifyRetrievalError,
  TelegramRetrievalError,
} from '../../src/integrations/telegram/telegramMediaRetrievalService.js';

const baseDeps = (mockClient) => ({
  getTelegramConfig: () => ({ channelId: '-100123' }),
  createTelegramClient: async () => mockClient,
});

test('retrieveMediaFromTelegram downloads buffer and verifies expectedFileSize', async () => {
  const payload = Buffer.from('original-photo-bytes');
  const mockClient = {
    getEntity: async () => ({ id: '100123' }),
    getMessages: async () => [{ id: 10, media: { document: {} } }],
    downloadMedia: async () => payload,
    disconnect: async () => {},
  };

  const res = await retrieveMediaFromTelegram(
    { telegramChannelId: '-100123', telegramMessageId: '10', expectedFileSize: payload.length },
    baseDeps(mockClient)
  );
  assert.equal(res.size, payload.length);
  assert.equal(Buffer.compare(res.buffer, payload), 0);
});

test('retrieveMediaFromTelegram handles missing message, missing media, and size mismatch', async () => {
  await assert.rejects(
    () =>
      retrieveMediaFromTelegram(
        { telegramChannelId: '-100123', telegramMessageId: '999' },
        baseDeps({
          getEntity: async () => ({}),
          getMessages: async () => [null],
          disconnect: async () => {},
        })
      ),
    (e) => e instanceof TelegramRetrievalError && e.code === 'TELEGRAM_MESSAGE_NOT_FOUND'
  );

  await assert.rejects(
    () =>
      retrieveMediaFromTelegram(
        { telegramChannelId: '-100123', telegramMessageId: '10' },
        baseDeps({
          getEntity: async () => ({}),
          getMessages: async () => [{ id: 10, media: null }],
          disconnect: async () => {},
        })
      ),
    (e) => e instanceof TelegramRetrievalError && e.code === 'TELEGRAM_MEDIA_NOT_FOUND'
  );

  await assert.rejects(
    () =>
      retrieveMediaFromTelegram(
        { telegramChannelId: '-100123', telegramMessageId: '10', expectedFileSize: 9999 },
        baseDeps({
          getEntity: async () => ({}),
          getMessages: async () => [{ id: 10, media: {} }],
          downloadMedia: async () => Buffer.from('short'),
          disconnect: async () => {},
        })
      ),
    (e) => e instanceof TelegramRetrievalError && e.code === 'MEDIA_SIZE_MISMATCH'
  );
});

test('classifyRetrievalError handles FLOOD_WAIT, unauthorized, and connection errors', () => {
  const flood = classifyRetrievalError({ message: 'FLOOD_WAIT_12' });
  assert.equal(flood.code, 'TELEGRAM_FLOOD_WAIT');
  assert.equal(flood.retryAfterSeconds, 12);

  assert.equal(classifyRetrievalError({ message: 'AUTH_KEY_UNREGISTERED' }).code, 'TELEGRAM_UNAUTHORIZED');
  assert.equal(classifyRetrievalError({ message: 'ECONNRESET' }).code, 'TELEGRAM_CONNECTION_ERROR');
});
