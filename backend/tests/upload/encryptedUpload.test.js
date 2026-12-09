import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { generateDek, wrapDek, unwrapDek } from '../../src/crypto/keyManagement.js';
import { encryptBuffer, decryptBuffer, CPENC1_VERSION } from '../../src/crypto/cpenc1.js';
import { createMediaRecord } from '../../src/services/uploadJobService.js';

const TEST_KEK_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_ENV = { MEDIA_KEK_VERSION: 'v1', MEDIA_KEK_V1: TEST_KEK_V1 };

test('Stage 5 encrypted upload pipeline: stable mediaId, CPENC1 ciphertext, wrapped DEK, and atomic media insert', async () => {
  const userId = 'user-1';
  const mediaId = crypto.randomUUID();
  const plaintext = Buffer.from('original-photo-bytes-for-stage-5');

  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId, mediaId });
  assert.equal(encrypted.subarray(0, 6).toString('ascii'), 'CPENC1');
  assert.equal(encrypted.includes(plaintext), false);

  const { kekVersion, wrappedDek } = wrapDek({ dek, userId, mediaId, envSource: TEST_ENV });
  assert.equal(kekVersion, 'v1');

  let insertedRow = null;
  const mockDb = {
    from: (table) => {
      assert.equal(table, 'media');
      return {
        insert: (row) => {
          insertedRow = row;
          return {
            select: () => ({
              single: async () => ({ data: { ...row }, error: null }),
            }),
          };
        },
      };
    },
  };

  const media = await createMediaRecord(
    {
      id: mediaId,
      userId,
      fileName: 'photo.jpg',
      mediaType: 'photo',
      mimeType: 'image/jpeg',
      fileSize: plaintext.length,
      fileExtension: 'jpg',
      telegramChannelId: '-100123',
      telegramMessageId: '456',
      isEncrypted: true,
      wrappedDek,
      kekVersion,
      encFormatVersion: CPENC1_VERSION,
    },
    mockDb
  );

  assert.equal(insertedRow.id, mediaId);
  assert.equal(insertedRow.is_encrypted, true);
  assert.equal(insertedRow.wrapped_dek, wrappedDek);
  assert.equal(insertedRow.kek_version, 'v1');
  assert.equal(insertedRow.enc_format_version, 1);

  // Verify round-trip decryption using stored metadata
  const unwrapped = unwrapDek({
    wrappedDek: media.wrapped_dek,
    userId,
    mediaId: media.id,
    kekVersion: media.kek_version,
    envSource: TEST_ENV,
  });
  const decrypted = decryptBuffer({ encrypted, dek: unwrapped, userId, mediaId: media.id });
  assert.equal(decrypted.equals(plaintext), true);
});

test('Stage C: retries generate fresh DEK and nonce prefix, and compensation_pending records DB failures', async () => {
  const { markCompensationPending, transitionJobStatus } = await import(
    '../../src/services/uploadJobService.js'
  );
  const userId = 'user-1';
  const mediaId = crypto.randomUUID();
  const plaintext = Buffer.from('retry-test-bytes');

  const dek1 = generateDek();
  const dek2 = generateDek();
  assert.equal(dek1.equals(dek2), false);
  const enc1 = encryptBuffer({ plaintext, dek: dek1, userId, mediaId });
  const enc2 = encryptBuffer({ plaintext, dek: dek2, userId, mediaId });
  assert.equal(enc1.subarray(23, 31).equals(enc2.subarray(23, 31)), false);

  let status = 'uploading';
  const mockDb = {
    from: () => ({
      update: (vals) => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              single: async () => {
                status = vals.status;
                return { data: { id: 'job-1', status }, error: null };
              },
            }),
          }),
        }),
      }),
    }),
  };

  await transitionJobStatus('job-1', 'uploading', 'media_pending', {}, mockDb);
  assert.equal(status, 'media_pending');
  await markCompensationPending('job-1', 'DB insert failed', mockDb);
  assert.equal(status, 'compensation_pending');
});
