import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  uploadFileToTelegram,
  classifyTelegramError,
  TelegramUploadError,
} from '../../src/integrations/telegram/telegramUploadService.js';
import { TEMP_UPLOADS_DIR } from '../../src/utils/tempFileCleanup.js';

test('uploadFileToTelegram uploads with forceDocument: true and extracts channel/message IDs', async () => {
  await fs.mkdir(TEMP_UPLOADS_DIR, { recursive: true });
  const tempFile = path.join(TEMP_UPLOADS_DIR, 'tg-mock-test.tmp');
  await fs.writeFile(tempFile, Buffer.from('mock-image-bytes'));

  let capturedOptions = null;
  const mockClient = {
    getEntity: async () => ({ id: '100123456' }),
    sendFile: async (_entity, opts) => {
      capturedOptions = opts;
      return { id: 42, peerId: { channelId: '100123456' } };
    },
    disconnect: async () => {},
  };

  try {
    const result = await uploadFileToTelegram(
      { filePath: tempFile, originalFilename: 'vacation.jpg' },
      {
        getTelegramConfig: () => ({ channelId: '-100123456' }),
        createTelegramClient: async () => mockClient,
      }
    );

    assert.equal(capturedOptions.forceDocument, true);
    assert.equal(capturedOptions.file, tempFile);
    assert.equal(result.telegramChannelId, '100123456');
    assert.equal(result.telegramMessageId, '42');
    assert.equal(result.originalFilename, 'vacation.jpg');
  } finally {
    await fs.unlink(tempFile).catch(() => {});
  }
});

test('uploadFileToTelegram rejects missing file before connecting', async () => {
  await assert.rejects(
    () => uploadFileToTelegram({ filePath: 'nonexistent.tmp', originalFilename: 'a.jpg' }),
    (err) => err instanceof TelegramUploadError && err.code === 'TEMP_FILE_UNREADABLE' && err.outcome === 'REJECTED_BEFORE_UPLOAD'
  );
});

test('classifyTelegramError distinguishes FLOOD_WAIT, permission denied, and unknown outcome', () => {
  const flood = classifyTelegramError({ message: 'FLOOD_WAIT_15' });
  assert.equal(flood.code, 'TELEGRAM_FLOOD_WAIT');
  assert.equal(flood.retryAfterSeconds, 15);
  assert.equal(flood.outcome, 'REJECTED_BEFORE_UPLOAD');

  const perm = classifyTelegramError({ message: 'CHAT_WRITE_FORBIDDEN' });
  assert.equal(perm.code, 'TELEGRAM_PERMISSION_DENIED');
  assert.equal(perm.outcome, 'REJECTED_BEFORE_UPLOAD');

  const net = classifyTelegramError({ message: 'ECONNRESET' });
  assert.equal(net.code, 'TELEGRAM_OUTCOME_UNKNOWN');
  assert.equal(net.outcome, 'OUTCOME_UNKNOWN');
});
