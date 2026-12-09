import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUserAlbum,
  getUserAlbumById,
  updateUserAlbum,
  deleteUserAlbum,
  addMediaToUserAlbum,
  removeMediaFromUserAlbum,
} from '../../src/services/albumService.js';

const ALBUM_ID = '11111111-1111-4111-8111-111111111111';
const MEDIA_1 = '22222222-2222-4222-8222-222222222222';
const MEDIA_2 = '33333333-3333-4333-8333-333333333333';

test('createUserAlbum rejects empty or whitespace-only names', async () => {
  await assert.rejects(
    () => createUserAlbum({ userId: 'u1', name: '   ' }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_ALBUM_NAME'
  );
  await assert.rejects(
    () => createUserAlbum({ userId: 'u1', name: null }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_ALBUM_NAME'
  );
});

test('getUserAlbumById, updateUserAlbum, deleteUserAlbum validate UUID and return 404 when missing', async () => {
  await assert.rejects(
    () => getUserAlbumById({ userId: 'u1', albumId: 'bad-id' }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_ALBUM_ID'
  );

  const emptyDb = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      }),
    }),
  };

  await assert.rejects(
    () => getUserAlbumById({ userId: 'u1', albumId: ALBUM_ID }, emptyDb),
    (err) => err.statusCode === 404 && err.code === 'ALBUM_NOT_FOUND'
  );
  await assert.rejects(
    () => updateUserAlbum({ userId: 'u1', albumId: ALBUM_ID, name: 'New' }, emptyDb),
    (err) => err.statusCode === 404 && err.code === 'ALBUM_NOT_FOUND'
  );
  await assert.rejects(
    () => deleteUserAlbum({ userId: 'u1', albumId: ALBUM_ID }, emptyDb),
    (err) => err.statusCode === 404 && err.code === 'ALBUM_NOT_FOUND'
  );
});

test('addMediaToUserAlbum deduplicates mediaIds, skips existing, and reports invalidIds', async () => {
  const inserted = [];
  const fakeDb = {
    from: (table) => {
      if (table === 'albums') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: ALBUM_ID }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'media') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: [{ id: MEDIA_1 }], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'album_media') {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          }),
          insert: async (rows) => {
            inserted.push(...rows);
            return { error: null };
          },
        };
      }
      return {};
    },
  };

  const res = await addMediaToUserAlbum(
    { userId: 'u1', albumId: ALBUM_ID, mediaIds: [MEDIA_1, MEDIA_1, MEDIA_2] },
    fakeDb
  );

  assert.equal(res.addedCount, 1);
  assert.equal(res.skippedCount, 0);
  assert.deepEqual(res.invalidIds, [MEDIA_2]);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].media_id, MEDIA_1);
});

test('removeMediaFromUserAlbum removes association without deleting media', async () => {
  let deletedFrom = null;
  const fakeDb = {
    from: (table) => {
      if (table === 'albums') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: ALBUM_ID }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'album_media') {
        return {
          delete: () => ({
            eq: () => ({
              eq: async () => {
                deletedFrom = table;
                return { error: null };
              },
            }),
          }),
        };
      }
      return {};
    },
  };

  const res = await removeMediaFromUserAlbum(
    { userId: 'u1', albumId: ALBUM_ID, mediaId: MEDIA_1 },
    fakeDb
  );
  assert.equal(res.removed, true);
  assert.equal(deletedFrom, 'album_media');
});
