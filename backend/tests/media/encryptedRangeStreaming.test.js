import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  parseHttpRangeHeader,
  prepareEncryptedMediaRange,
} from '../../src/services/mediaDeliveryService.js';
import { generateDek, wrapDek } from '../../src/crypto/keyManagement.js';
import { encryptBuffer, CPENC1_BLOCK_SIZE, CPENC1_HEADER_SIZE } from '../../src/crypto/cpenc1.js';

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

test('parseHttpRangeHeader handles full, start-end, open-ended, suffix, and invalid/416 ranges', () => {
  assert.deepEqual(parseHttpRangeHeader(null, 1000), { isRange: false, start: 0, end: 999 });
  assert.deepEqual(parseHttpRangeHeader('bytes=0-100', 1000), { isRange: true, start: 0, end: 100 });
  assert.deepEqual(parseHttpRangeHeader('bytes=500-', 1000), { isRange: true, start: 500, end: 999 });
  assert.deepEqual(parseHttpRangeHeader('bytes=-200', 1000), { isRange: true, start: 800, end: 999 });

  assert.throws(() => parseHttpRangeHeader('bytes=1000-1005', 1000), /Range not satisfiable/);
  assert.throws(() => parseHttpRangeHeader('bytes=500-100', 1000), /Range not satisfiable/);
  assert.throws(() => parseHttpRangeHeader('bytes=-0', 1000), /Invalid suffix range/);
  assert.throws(() => parseHttpRangeHeader('bytes=0-10,20-30', 1000), /Malformed Range header/);
  assert.throws(() => parseHttpRangeHeader('items=0-10', 1000), /Malformed Range header/);
});

test('prepareEncryptedMediaRange streams exact plaintext slices without downloading full Telegram object', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const mediaId = '33333333-3333-4333-8333-333333333333';
  const plaintext = crypto.randomBytes(CPENC1_BLOCK_SIZE * 2 + 300);
  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId, mediaId });
  const { kekVersion, wrappedDek } = wrapDek({ dek, userId, mediaId, envSource: TEST_ENV });

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userId,
      file_name: 'video.mp4',
      mime_type: 'video/mp4',
      file_size: plaintext.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '20',
      status: 'active',
      is_encrypted: true,
      wrapped_dek: wrappedDek,
      kek_version: kekVersion,
      enc_format_version: 1,
    },
  ]);

  let totalTelegramBytesRequested = 0;
  const rangeFn = async ({ offset, limit }) => {
    totalTelegramBytesRequested += limit;
    return encrypted.subarray(offset, offset + limit);
  };

  // Range inside block 0 (seeking/initial playback)
  const ctx = await prepareEncryptedMediaRange(
    { userId, mediaId, rangeHeader: 'bytes=100-1099' },
    { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }
  );
  assert.equal(ctx.isRange, true);
  assert.equal(ctx.contentLength, 1000);
  assert.equal(ctx.plaintextSize, plaintext.length);

  const chunks = [];
  for await (const c of ctx.streamPlaintextChunks()) {
    chunks.push(c);
  }
  assert.equal(Buffer.concat(chunks).equals(plaintext.subarray(100, 1100)), true);
  // Only header (64B) + block 0 (524304B) requested, NOT the full >1MB file
  assert.equal(totalTelegramBytesRequested, CPENC1_HEADER_SIZE + CPENC1_BLOCK_SIZE + 16);

  // Multi-block range spanning block 1 into final partial block 2
  const spanStart = CPENC1_BLOCK_SIZE * 2 - 50;
  const spanEnd = plaintext.length - 1;
  const spanCtx = await prepareEncryptedMediaRange(
    { userId, mediaId, rangeHeader: `bytes=${spanStart}-${spanEnd}` },
    { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }
  );
  const spanChunks = [];
  for await (const c of spanCtx.streamPlaintextChunks()) {
    spanChunks.push(c);
  }
  assert.equal(Buffer.concat(spanChunks).equals(plaintext.subarray(spanStart, spanEnd + 1)), true);
});

test('prepareEncryptedMediaRange rejects tampered block before releasing its plaintext and respects user isolation', async () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const mediaId = '33333333-3333-4333-8333-333333333333';
  const plaintext = crypto.randomBytes(CPENC1_BLOCK_SIZE + 100);
  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId: userA, mediaId });
  const { kekVersion, wrappedDek } = wrapDek({ dek, userId: userA, mediaId, envSource: TEST_ENV });

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userA,
      file_name: 'video.mp4',
      mime_type: 'video/mp4',
      file_size: plaintext.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '21',
      status: 'active',
      is_encrypted: true,
      wrapped_dek: wrappedDek,
      kek_version: kekVersion,
      enc_format_version: 1,
    },
  ]);

  // Cross-user rejected
  await assert.rejects(
    () =>
      prepareEncryptedMediaRange(
        { userId: userB, mediaId, rangeHeader: 'bytes=0-99' },
        { db, envSource: TEST_ENV, retrieveTelegramByteRange: async () => Buffer.alloc(0) }
      ),
    /Media not found/
  );

  // Tampered block 0 rejected before yielding any plaintext
  const tampered = Buffer.from(encrypted);
  tampered[CPENC1_HEADER_SIZE + 10] ^= 0xff;
  const ctx = await prepareEncryptedMediaRange(
    { userId: userA, mediaId, rangeHeader: 'bytes=0-99' },
    {
      db,
      envSource: TEST_ENV,
      retrieveTelegramByteRange: async ({ offset, limit }) => tampered.subarray(offset, offset + limit),
    }
  );
  await assert.rejects(async () => {
    for await (const chunk of ctx.streamPlaintextChunks()) {
      assert.fail(`Should never yield unauthenticated plaintext (${chunk.length} bytes)`);
    }
  }, /Block 0 authentication failed/);

  // Mid-stream failure: block 0 succeeds, block 1 is tampered -> block 0 yielded, block 1 throws before yielding
  const tamperedBlock1 = Buffer.from(encrypted);
  tamperedBlock1[CPENC1_HEADER_SIZE + CPENC1_BLOCK_SIZE + 16 + 5] ^= 0xff;
  const midCtx = await prepareEncryptedMediaRange(
    { userId: userA, mediaId, rangeHeader: `bytes=${CPENC1_BLOCK_SIZE - 10}-${plaintext.length - 1}` },
    {
      db,
      envSource: TEST_ENV,
      retrieveTelegramByteRange: async ({ offset, limit }) => tamperedBlock1.subarray(offset, offset + limit),
    }
  );
  const yielded = [];
  await assert.rejects(async () => {
    for await (const chunk of midCtx.streamPlaintextChunks()) {
      yielded.push(chunk);
    }
  }, /Block 1 authentication failed/);
  assert.equal(yielded.length, 1);
  assert.equal(yielded[0].equals(plaintext.subarray(CPENC1_BLOCK_SIZE - 10, CPENC1_BLOCK_SIZE)), true);
});

test('concurrent range requests and AbortSignal premature disconnect handling', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const mediaId = '33333333-3333-4333-8333-333333333333';
  const plaintext = crypto.randomBytes(CPENC1_BLOCK_SIZE + 500);
  const dek = generateDek();
  const encrypted = encryptBuffer({ plaintext, dek, userId, mediaId });
  const { kekVersion, wrappedDek } = wrapDek({ dek, userId, mediaId, envSource: TEST_ENV });

  const db = createMockDb([
    {
      id: mediaId,
      user_id: userId,
      file_name: 'video.mp4',
      mime_type: 'video/mp4',
      file_size: plaintext.length,
      telegram_channel_id: '-1001',
      telegram_message_id: '22',
      status: 'active',
      is_encrypted: true,
      wrapped_dek: wrappedDek,
      kek_version: kekVersion,
      enc_format_version: 1,
    },
  ]);

  const rangeFn = async ({ offset, limit }) => encrypted.subarray(offset, offset + limit);

  // Concurrent independent range requests
  const [ctx1, ctx2] = await Promise.all([
    prepareEncryptedMediaRange({ userId, mediaId, rangeHeader: 'bytes=0-1023' }, { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }),
    prepareEncryptedMediaRange({ userId, mediaId, rangeHeader: 'bytes=-256' }, { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }),
  ]);

  const collect = async (ctx) => {
    const out = [];
    for await (const c of ctx.streamPlaintextChunks()) out.push(c);
    return Buffer.concat(out);
  };
  const [b1, b2] = await Promise.all([collect(ctx1), collect(ctx2)]);
  assert.equal(b1.equals(plaintext.subarray(0, 1024)), true);
  assert.equal(b2.equals(plaintext.subarray(plaintext.length - 256)), true);

  // Premature abort stops iteration cleanly without unhandled rejection
  const ac = new AbortController();
  const abortCtx = await prepareEncryptedMediaRange(
    { userId, mediaId, rangeHeader: 'bytes=0-', signal: ac.signal },
    { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }
  );
  const streamed = [];
  for await (const c of abortCtx.streamPlaintextChunks()) {
    streamed.push(c);
    ac.abort();
  }
  assert.equal(streamed.length, 1);

  // Full video request without Range header streams 200 OK plaintext
  const fullCtx = await prepareEncryptedMediaRange(
    { userId, mediaId, rangeHeader: null },
    { db, envSource: TEST_ENV, retrieveTelegramByteRange: rangeFn }
  );
  assert.equal(fullCtx.isRange, false);
  assert.equal(fullCtx.contentLength, plaintext.length);
  const fullBytes = await collect(fullCtx);
  assert.equal(fullBytes.equals(plaintext), true);
});
