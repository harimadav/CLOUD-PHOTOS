import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseListQuery,
  updateUserMediaFavorite,
} from '../../src/services/mediaMetadataService.js';

test('parseListQuery parses favorite=true filter', () => {
  assert.equal(parseListQuery({}).favoriteOnly, false);
  assert.equal(parseListQuery({ favorite: 'true' }).favoriteOnly, true);
  assert.equal(parseListQuery({ favorite: 'false' }).favoriteOnly, false);
});

test('updateUserMediaFavorite validates UUID and boolean is_favorite', async () => {
  await assert.rejects(
    () => updateUserMediaFavorite({ userId: 'u1', mediaId: 'bad-id', isFavorite: true }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_MEDIA_ID'
  );

  await assert.rejects(
    () =>
      updateUserMediaFavorite({
        userId: 'u1',
        mediaId: '84485027-935c-4903-992b-587c7119ccc4',
        isFavorite: 'yes',
      }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_FAVORITE_VALUE'
  );
});

test('updateUserMediaFavorite returns 404 when media is missing or owned by another user', async () => {
  const fakeDb = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () =>
      updateUserMediaFavorite(
        {
          userId: 'u1',
          mediaId: '84485027-935c-4903-992b-587c7119ccc4',
          isFavorite: true,
        },
        fakeDb
      ),
    (err) => err.statusCode === 404 && err.code === 'MEDIA_NOT_FOUND'
  );
});

test('updateUserMediaFavorite updates is_favorite and returns serialized item', async () => {
  const fakeDb = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: '84485027-935c-4903-992b-587c7119ccc4',
                    file_name: 'photo.png',
                    media_type: 'photo',
                    mime_type: 'image/png',
                    file_size: 1234,
                    file_extension: 'png',
                    is_favorite: true,
                    created_at: '2026-12-03T00:00:00Z',
                    updated_at: '2026-12-03T00:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const item = await updateUserMediaFavorite(
    {
      userId: 'u1',
      mediaId: '84485027-935c-4903-992b-587c7119ccc4',
      isFavorite: true,
    },
    fakeDb
  );

  assert.equal(item.id, '84485027-935c-4903-992b-587c7119ccc4');
  assert.equal(item.is_favorite, true);
  assert.equal(item.telegram_channel_id, undefined);
});
