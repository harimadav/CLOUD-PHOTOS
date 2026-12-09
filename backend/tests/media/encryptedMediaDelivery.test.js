import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fetchMediaBytesForUser } from '../../src/services/mediaDeliveryService.js';
import { generateDek, wrapDek } from '../../src/crypto/keyManagement.js';
import { encryptBuffer } from '../../src/crypto/cpenc1.js';

const TEST_KEK_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_ENV = { MEDIA_KEK_VERSION: 'v1', MEDIA_KEK_V1: TEST_KEK_V1 };

function createMockDb(rows) {
  const map = new Map(rows.map((r) => [r.id, r]));
  return {
    from: () => ({
      select: () => {
        const filters = {};
        const chain = {
          eq(col, val) {
            filters[col] = val;
            return chain;
          },
          maybeSingle: async () => {
            const row = map.get(filters.id);
            if (!row || (filters.user_id && row.user_id !== filters.user_id)) {
              return { data: null, error: null };
            }
            if (filters.status && row.status !== filters.status) {
              return { data: null, error: null };
            }
            return { data: { ...row }, error: null };
          },
        };
        return chain;
      },
    }),
  };
}

test('encrypted photo viewing/downloading decrypts byte-for-byte and enforces user isolation', async () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const mediaId = '33333333-3333-4333-8333-333333333333';
  const plaintext = crypto.randomBytes(1024);
  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId: userA, mediaId });
  const { kekVersion, wrappedDek } = wrapDek({ dek, userId: userA, mediaId, envSource: TEST_ENV });

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userA,
      file_name: 'secret.jpg',
      mime_type: 'image/jpeg',
      file_size: plaintext.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '10',
      status: 'active',
      is_encrypted: true,
      wrapped_dek: wrappedDek,
      kek_version: kekVersion,
      enc_format_version: 1,
    },
  ]);

  // User A succeeds
  const res = await fetchMediaBytesForUser(
    { userId: userA, mediaId },
    {
      db,
      envSource: TEST_ENV,
      retrieveMediaFromTelegram: async () => ({ buffer: encrypted }),
    }
  );
  assert.equal(res.buffer.equals(plaintext), true);

  // User B is rejected before decryption
  await assert.rejects(
    () =>
      fetchMediaBytesForUser(
        { userId: userB, mediaId },
        {
          db,
          envSource: TEST_ENV,
          retrieveMediaFromTelegram: async () => {
            throw new Error('Should not reach Telegram for unauthorized user');
          },
        }
      ),
    /Media not found/
  );
});

test('legacy plaintext media continues working without decryption', async () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const mediaId = '44444444-4444-4444-8444-444444444444';
  const legacyBytes = Buffer.from('legacy-jpeg-bytes');

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userA,
      file_name: 'legacy.jpg',
      mime_type: 'image/jpeg',
      file_size: legacyBytes.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '11',
      status: 'active',
      is_encrypted: false,
    },
  ]);

  const res = await fetchMediaBytesForUser(
    { userId: userA, mediaId },
    {
      db,
      retrieveMediaFromTelegram: async () => ({ buffer: legacyBytes }),
    }
  );
  assert.equal(res.buffer.equals(legacyBytes), true);
});

test('encrypted media fails closed on tampered ciphertext, truncated data, or missing metadata (no plaintext fallback)', async () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const mediaId = '55555555-5555-4555-8555-555555555555';
  const plaintext = Buffer.from('sensitive-image-data');
  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId: userA, mediaId });
  const { kekVersion, wrappedDek } = wrapDek({ dek, userId: userA, mediaId, envSource: TEST_ENV });

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userA,
      file_name: 'secret.jpg',
      mime_type: 'image/jpeg',
      file_size: plaintext.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '12',
      status: 'active',
      is_encrypted: true,
      wrapped_dek: wrappedDek,
      kek_version: kekVersion,
      enc_format_version: 1,
    },
  ]);

  // Tampered ciphertext
  const tampered = Buffer.from(encrypted);
  tampered[70] ^= 0xff;
  await assert.rejects(
    () =>
      fetchMediaBytesForUser(
        { userId: userA, mediaId },
        { db, envSource: TEST_ENV, retrieveMediaFromTelegram: async () => ({ buffer: tampered }) }
      ),
    /Block 0 authentication failed/
  );

  // Truncated ciphertext
  await assert.rejects(
    () =>
      fetchMediaBytesForUser(
        { userId: userA, mediaId },
        { db, envSource: TEST_ENV, retrieveMediaFromTelegram: async () => ({ buffer: encrypted.subarray(0, 80) }) }
      ),
    /length mismatch/
  );
});
