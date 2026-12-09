import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFilenameForHeader,
  getTrustedMediaForDelivery,
  fetchMediaBytesForUser,
} from '../../src/services/mediaDeliveryService.js';
import { AppError } from '../../src/utils/AppError.js';

test('sanitizeFilenameForHeader strips CR/LF, quotes, and path separators', () => {
  assert.equal(sanitizeFilenameForHeader('my"photo\r\n/../test.jpg'), 'my_photo___.._test.jpg');
  assert.equal(sanitizeFilenameForHeader(''), 'download');
});

test('getTrustedMediaForDelivery rejects invalid UUID and returns 404 when missing', async () => {
  await assert.rejects(
    () => getTrustedMediaForDelivery({ userId: 'user-1', mediaId: 'bad-id' }),
    (e) => e instanceof AppError && e.statusCode === 400 && e.code === 'INVALID_MEDIA_ID'
  );

  const mockDbMissing = {
    from: () => ({
      select: () => {
        const chain = {
          eq: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return chain;
      },
    }),
  };

  await assert.rejects(
    () =>
      getTrustedMediaForDelivery(
        { userId: 'user-1', mediaId: '11111111-1111-4111-8111-111111111111' },
        mockDbMissing
      ),
    (e) => e instanceof AppError && e.statusCode === 404 && e.code === 'MEDIA_NOT_FOUND'
  );
});

test('fetchMediaBytesForUser resolves trusted DB refs and returns buffer', async () => {
  const payload = Buffer.from('byte-exact-image');
  const mockDb = {
    from: () => ({
      select: () => {
        const chain = {
          eq: () => chain,
          maybeSingle: async () => ({
            data: {
              id: '11111111-1111-4111-8111-111111111111',
              user_id: 'user-1',
              file_name: 'pic.jpg',
              media_type: 'photo',
              mime_type: 'image/jpeg',
              file_size: payload.length,
              telegram_channel_id: '-100123',
              telegram_message_id: '55',
              status: 'active',
            },
            error: null,
          }),
        };
        return chain;
      },
    }),
  };

  const res = await fetchMediaBytesForUser(
    { userId: 'user-1', mediaId: '11111111-1111-4111-8111-111111111111' },
    {
      db: mockDb,
      retrieveMediaFromTelegram: async () => ({ buffer: payload, size: payload.length }),
    }
  );
  assert.equal(Buffer.compare(res.buffer, payload), 0);
  assert.equal(res.media.file_name, 'pic.jpg');
});
