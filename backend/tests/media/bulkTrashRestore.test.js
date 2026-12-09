import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bulkTrashUserMedia,
  bulkRestoreUserMedia,
} from '../../src/services/mediaMetadataService.js';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';

test('bulkTrashUserMedia and bulkRestoreUserMedia reject empty and >50 arrays', async () => {
  await assert.rejects(
    () => bulkTrashUserMedia({ userId: 'u1', mediaIds: [] }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_MEDIA_IDS'
  );
  await assert.rejects(
    () => bulkRestoreUserMedia({ userId: 'u1', mediaIds: Array(51).fill(ID_1) }),
    (err) => err.statusCode === 400 && err.code === 'BATCH_LIMIT_EXCEEDED'
  );
});

test('bulkTrashUserMedia deduplicates IDs and reports partial success/failure', async () => {
  const fakeDb = {
    from: () => ({
      update: (payload) => ({
        eq: (_c, idVal) => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => {
                  if (idVal === ID_1) {
                    return {
                      data: {
                        id: ID_1,
                        file_name: 'a.png',
                        media_type: 'photo',
                        mime_type: 'image/png',
                        file_size: 10,
                        file_extension: 'png',
                        is_favorite: false,
                        status: payload.status,
                        trashed_at: payload.trashed_at,
                        purge_at: payload.purge_at,
                        created_at: '2026-12-03T00:00:00Z',
                        updated_at: '2026-12-03T00:00:00Z',
                      },
                      error: null,
                    };
                  }
                  return { data: null, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await bulkTrashUserMedia(
    { userId: 'u1', mediaIds: [ID_1, ID_1, ID_2] },
    fakeDb
  );

  assert.equal(res.summary.requested, 2);
  assert.equal(res.summary.succeeded, 1);
  assert.equal(res.summary.failed, 1);
  assert.deepEqual(res.succeeded, [ID_1]);
  assert.equal(res.failed[0].mediaId, ID_2);
  assert.equal(res.failed[0].code, 'MEDIA_NOT_FOUND');
});

test('bulkRestoreUserMedia restores trashed items and reports failures', async () => {
  const fakeDb = {
    from: () => ({
      update: (payload) => ({
        eq: (_c, idVal) => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => {
                  if (idVal === ID_1) {
                    return {
                      data: {
                        id: ID_1,
                        file_name: 'a.png',
                        media_type: 'photo',
                        mime_type: 'image/png',
                        file_size: 10,
                        file_extension: 'png',
                        is_favorite: true,
                        status: payload.status,
                        trashed_at: null,
                        purge_at: null,
                        created_at: '2026-12-03T00:00:00Z',
                        updated_at: '2026-12-03T00:00:00Z',
                      },
                      error: null,
                    };
                  }
                  return { data: null, error: null };
                },
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const res = await bulkRestoreUserMedia({ userId: 'u1', mediaIds: [ID_1, ID_2] }, fakeDb);
  assert.equal(res.summary.succeeded, 1);
  assert.equal(res.summary.failed, 1);
  assert.deepEqual(res.succeeded, [ID_1]);
});
