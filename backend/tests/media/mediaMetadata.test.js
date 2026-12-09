import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeMediaItem,
  parseListQuery,
  getUserMediaById,
} from '../../src/services/mediaMetadataService.js';
import { AppError } from '../../src/utils/AppError.js';

test('serializeMediaItem excludes Telegram references and sensitive fields', () => {
  const serialized = serializeMediaItem({
    id: '11111111-1111-4111-8111-111111111111',
    user_id: 'user-1',
    file_name: 'photo.jpg',
    media_type: 'photo',
    mime_type: 'image/jpeg',
    file_size: 1024,
    file_extension: 'jpg',
    telegram_channel_id: '-100123',
    telegram_message_id: '42',
    telegram_file_id: 'secret-file-id',
    is_favorite: false,
    created_at: '2026-12-03T00:00:00Z',
    updated_at: '2026-12-03T00:00:00Z',
  });

  assert.equal('telegram_channel_id' in serialized, false);
  assert.equal('telegram_message_id' in serialized, false);
  assert.equal('telegram_file_id' in serialized, false);
  assert.equal('user_id' in serialized, false);
  assert.equal(serialized.file_name, 'photo.jpg');
});

test('parseListQuery validates limit, mediaType, and cursor', () => {
  assert.deepEqual(parseListQuery({}), {
    limit: 50,
    mediaType: null,
    cursor: null,
    favoriteOnly: false,
    status: 'active',
    search: null,
    year: null,
    month: null,
    day: null,
    tzOffsetMinutes: 0,
  });
  assert.deepEqual(parseListQuery({ limit: '20', mediaType: 'photo' }), {
    limit: 20,
    mediaType: 'photo',
    cursor: null,
    favoriteOnly: false,
    status: 'active',
    search: null,
    year: null,
    month: null,
    day: null,
    tzOffsetMinutes: 0,
  });
  assert.throws(() => parseListQuery({ limit: '101' }), (e) => e instanceof AppError && e.code === 'INVALID_PAGINATION');
  assert.throws(() => parseListQuery({ mediaType: 'audio' }), (e) => e instanceof AppError && e.code === 'INVALID_MEDIA_TYPE');
  assert.throws(() => parseListQuery({ cursor: 'bad-cursor' }), (e) => e instanceof AppError && e.code === 'INVALID_PAGINATION');
});

test('getUserMediaById rejects invalid UUID and returns 404 when missing', async () => {
  await assert.rejects(
    () => getUserMediaById({ userId: 'user-1', mediaId: 'not-a-uuid' }),
    (e) => e instanceof AppError && e.statusCode === 400 && e.code === 'INVALID_MEDIA_ID'
  );

  const mockDbMissing = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () => getUserMediaById({ userId: 'user-1', mediaId: '11111111-1111-4111-8111-111111111111' }, mockDbMissing),
    (e) => e instanceof AppError && e.statusCode === 404 && e.code === 'MEDIA_NOT_FOUND'
  );
});
