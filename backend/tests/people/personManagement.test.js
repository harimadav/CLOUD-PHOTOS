import test from 'node:test';
import assert from 'node:assert/strict';

import {
  listUserPeople,
  listPersonMedia,
  renameUserPerson,
  mergeUserPeople,
  splitUserPerson,
  removeFaceFromPerson,
  updatePersonRepresentative,
  deleteUserPerson,
} from '../../src/services/personManagementService.js';

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const F1 = '33333333-3333-4333-8333-333333333333';
const F2 = '44444444-4444-4444-8444-444444444444';

test('personManagementService validates UUIDs and rejects invalid inputs', async () => {
  await assert.rejects(() => listPersonMedia({ userId: 'u1', personId: 'bad-id' }), { statusCode: 400 });
  await assert.rejects(() => renameUserPerson({ userId: 'u1', personId: P1, name: '   ' }), { statusCode: 400 });
  await assert.rejects(() => mergeUserPeople({ userId: 'u1', sourcePersonId: P1, destinationPersonId: P1 }), {
    statusCode: 400,
  });
  await assert.rejects(() => splitUserPerson({ userId: 'u1', personId: P1, faceIds: [] }), { statusCode: 400 });
  await assert.rejects(() => removeFaceFromPerson({ userId: 'u1', personId: P1, faceId: 'bad' }), { statusCode: 400 });
  await assert.rejects(() => updatePersonRepresentative({ userId: 'u1', personId: P1, faceId: 'bad' }), {
    statusCode: 400,
  });
  await assert.rejects(() => deleteUserPerson({ userId: 'u1', personId: 'bad' }), { statusCode: 400 });
});

test('listUserPeople and listPersonMedia deduplicate media and exclude embeddings', async () => {
  const db = {
    from(table) {
      if (table === 'people') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: P1, name: 'Alice', representative_face_id: F1 }, error: null }),
              }),
              order: () => ({
                order: () => ({
                  range: async () => ({
                    data: [{ id: P1, name: 'Alice', representative_face_id: F1, created_at: '2026-12-01', updated_at: '2026-12-02' }],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'faces') {
        return {
          select: (cols) => {
            if (cols.includes('media!inner(*)')) {
              return {
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      eq: async () => ({
                        data: [
                          { media_id: 'm1', media: { id: 'm1', file_name: 'a.jpg', media_type: 'photo', created_at: '2026-12-02T00:00:00Z' } },
                          { media_id: 'm1', media: { id: 'm1', file_name: 'a.jpg', media_type: 'photo', created_at: '2026-12-02T00:00:00Z' } },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                in: () => ({
                  eq: () => ({
                    eq: async () => ({
                      data: [
                        { id: F1, person_id: P1, media_id: 'm1', media: { status: 'active' } },
                        { id: F2, person_id: P1, media_id: 'm1', media: { status: 'active' } },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        };
      }
      throw new Error(`Unexpected ${table}`);
    },
  };

  const peopleRes = await listUserPeople({ userId: 'u1' }, db);
  assert.equal(peopleRes.items.length, 1);
  assert.equal(peopleRes.items[0].photoCount, 1);
  assert.equal(peopleRes.items[0].representativeMediaId, 'm1');
  assert.equal('embedding' in peopleRes.items[0], false);

  const mediaRes = await listPersonMedia({ userId: 'u1', personId: P1 }, db);
  assert.equal(mediaRes.items.length, 1);
  assert.equal(mediaRes.items[0].id, 'm1');
});

test('mergeUserPeople, renameUserPerson, and deleteUserPerson work with ownership checks', async () => {
  const db = {
    from(table) {
      if (table === 'people') {
        return {
          select: () => ({
            eq: () => ({
              in: async () => ({
                data: [
                  { id: P1, representative_face_id: F1 },
                  { id: P2, representative_face_id: null },
                ],
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: { id: P1, name: 'Alice', representative_face_id: F1, updated_at: '2026-12-04' },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({ data: { id: P1 }, error: null }),
                }),
                then: (resolve) => resolve({ error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'faces') {
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected ${table}`);
    },
  };

  const renamed = await renameUserPerson({ userId: 'u1', personId: P1, name: '  Alice  ' }, db);
  assert.equal(renamed.name, 'Alice');

  const merged = await mergeUserPeople({ userId: 'u1', sourcePersonId: P1, destinationPersonId: P2 }, db);
  assert.equal(merged.merged, true);

  const deleted = await deleteUserPerson({ userId: 'u1', personId: P1 }, db);
  assert.equal(deleted.deleted, true);
});
