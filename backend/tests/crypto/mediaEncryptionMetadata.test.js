import test from 'node:test';
import assert from 'node:assert/strict';
import {
  persistMediaEncryptionMetadata,
  getMediaEncryptionMetadata,
  updateRewrappedDek,
} from '../../src/services/mediaEncryptionMetadataService.js';

function createMockMediaDb(initialRows = []) {
  const rows = new Map(initialRows.map((r) => [r.id, { ...r }]));
  return {
    rows,
    from(table) {
      assert.equal(table, 'media');
      return {
        select: () => {
          const filters = {};
          const chain = {
            eq(col, val) {
              filters[col] = val;
              return chain;
            },
            maybeSingle: async () => {
              const row = rows.get(filters.id);
              if (!row || (filters.user_id && row.user_id !== filters.user_id)) {
                return { data: null, error: null };
              }
              return { data: { ...row }, error: null };
            },
          };
          return chain;
        },
        update: (vals) => {
          const filters = {};
          const chain = {
            eq(col, val) {
              filters[col] = val;
              return chain;
            },
            select: (cols) => ({
              maybeSingle: async () => {
                const row = rows.get(filters.id);
                if (
                  !row ||
                  (filters.user_id && row.user_id !== filters.user_id) ||
                  (filters.is_encrypted !== undefined && row.is_encrypted !== filters.is_encrypted)
                ) {
                  return { data: null, error: null };
                }
                const updated = { ...row, ...vals };
                rows.set(filters.id, updated);
                if (typeof cols === 'string') {
                  const picked = {};
                  for (const c of cols.split(',').map((s) => s.trim())) {
                    if (c in updated) picked[c] = updated[c];
                  }
                  return { data: picked, error: null };
                }
                return { data: { ...updated }, error: null };
              },
            }),
          };
          return chain;
        },
      };
    },
  };
}

test('legacy plaintext media defaults to is_encrypted=false and remains compatible', async () => {
  const db = createMockMediaDb([{ id: 'm-legacy', user_id: 'u1', is_encrypted: false }]);
  const meta = await getMediaEncryptionMetadata({ userId: 'u1', mediaId: 'm-legacy' }, db);
  assert.equal(meta.isEncrypted, false);
  assert.equal(meta.wrappedDek, null);
});

test('persistMediaEncryptionMetadata and getMediaEncryptionMetadata enforce ownership and fail closed', async () => {
  const db = createMockMediaDb([{ id: 'm1', user_id: 'u1', is_encrypted: false }]);
  const wrapped = 'w1:c2FsdA==:dGFn:Y2lwaGVy';

  const saved = await persistMediaEncryptionMetadata(
    { userId: 'u1', mediaId: 'm1', wrappedDek: wrapped, kekVersion: 'v1', encFormatVersion: 1 },
    db
  );
  assert.equal(saved.is_encrypted, true);
  assert.equal(saved.kek_version, 'v1');
  // Never expose wrapped_dek in persist response
  assert.equal(saved.wrapped_dek, undefined);

  const fetched = await getMediaEncryptionMetadata({ userId: 'u1', mediaId: 'm1' }, db);
  assert.equal(fetched.isEncrypted, true);
  assert.equal(fetched.wrappedDek, wrapped);
  assert.equal(fetched.kekVersion, 'v1');
  assert.equal(fetched.encFormatVersion, 1);

  // User B cannot retrieve or update User A's metadata
  await assert.rejects(
    () => getMediaEncryptionMetadata({ userId: 'u2', mediaId: 'm1' }, db),
    /Media record not found/
  );
  await assert.rejects(
    () =>
      persistMediaEncryptionMetadata(
        { userId: 'u2', mediaId: 'm1', wrappedDek: wrapped, kekVersion: 'v1', encFormatVersion: 1 },
        db
      ),
    /Media record not found/
  );
});

test('getMediaEncryptionMetadata fails closed on missing wrapped_dek, missing kek_version, or unsupported version', async () => {
  const db = createMockMediaDb([
    { id: 'm-no-dek', user_id: 'u1', is_encrypted: true, wrapped_dek: null, kek_version: 'v1', enc_format_version: 1 },
    { id: 'm-no-kek', user_id: 'u1', is_encrypted: true, wrapped_dek: 'w1:a:b:c', kek_version: null, enc_format_version: 1 },
    { id: 'm-bad-ver', user_id: 'u1', is_encrypted: true, wrapped_dek: 'w1:a:b:c', kek_version: 'v1', enc_format_version: 99 },
  ]);

  await assert.rejects(() => getMediaEncryptionMetadata({ userId: 'u1', mediaId: 'm-no-dek' }, db), /INVALID_ENCRYPTION_METADATA|missing or unsupported/);
  await assert.rejects(() => getMediaEncryptionMetadata({ userId: 'u1', mediaId: 'm-no-kek' }, db), /INVALID_ENCRYPTION_METADATA|missing or unsupported/);
  await assert.rejects(() => getMediaEncryptionMetadata({ userId: 'u1', mediaId: 'm-bad-ver' }, db), /INVALID_ENCRYPTION_METADATA|missing or unsupported/);
});

test('updateRewrappedDek updates wrapped_dek and kek_version without exposing DEK material', async () => {
  const db = createMockMediaDb([
    { id: 'm1', user_id: 'u1', is_encrypted: true, wrapped_dek: 'w1:old', kek_version: 'v1', enc_format_version: 1 },
  ]);

  const updated = await updateRewrappedDek(
    { userId: 'u1', mediaId: 'm1', wrappedDek: 'w1:new', kekVersion: 'v2', encFormatVersion: 1 },
    db
  );
  assert.equal(updated.kek_version, 'v2');
  assert.equal(updated.wrapped_dek, undefined);
  assert.equal(db.rows.get('m1').wrapped_dek, 'w1:new');
});
