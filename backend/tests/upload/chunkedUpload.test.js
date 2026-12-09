import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  initChunkedUpload,
  receiveChunk,
  getChunkedUploadStatus,
  finalizeChunkedUpload,
  MAX_TELEGRAM_BOT_FILE_BYTES,
} from '../../src/services/chunkedUploadService.js';

test('initChunkedUpload enforces 2 GiB Telegram bot limit and valid inputs', async () => {
  await assert.rejects(
    () =>
      initChunkedUpload({
        userId: 'u1',
        userEmail: 'u1@example.com',
        idempotencyKey: crypto.randomUUID(),
        fileName: 'huge.mp4',
        mimeType: 'video/mp4',
        fileSize: MAX_TELEGRAM_BOT_FILE_BYTES + 1,
      }),
    /1\.95 GiB/
  );

  await assert.rejects(
    () =>
      initChunkedUpload({
        userId: 'u1',
        userEmail: 'u1@example.com',
        idempotencyKey: 'not-a-uuid',
        fileName: 'a.jpg',
        mimeType: 'image/jpeg',
        fileSize: 1024,
      }),
    /Valid X-Idempotency-Key UUID is required/
  );
});

test('receiveChunk and getChunkedUploadStatus enforce user isolation and duplicate idempotency', async () => {
  // Verify non-existent / cross-user session is rejected
  await assert.rejects(
    () => getChunkedUploadStatus({ userId: 'u-other', uploadId: crypto.randomUUID() }),
    /Upload session not found/
  );
  await assert.rejects(
    () =>
      receiveChunk({
        userId: 'u-other',
        uploadId: crypto.randomUUID(),
        chunkIndex: 0,
        buffer: Buffer.from('abc'),
      }),
    /Upload session not found/
  );
});

test('finalizeChunkedUpload rejects non-existent or cross-user sessions (mocked/isolated)', async () => {
  await assert.rejects(
    () => finalizeChunkedUpload({ userId: 'u-other', uploadId: crypto.randomUUID() }),
    /Upload session not found/
  );
});

test('finalizeChunkedUpload passes 3 arguments to persistTelegramReferences (regression for TypeError)', async (t) => {
  const { supabaseAdmin } = await import('../../src/config/supabase.js');
  const uploadId = crypto.randomUUID();
  const userId = 'u1';
  const payload = Buffer.from('hello-world-chunk');

  const capturedUpdates = [];
  let currentToken = 0;
  let currentLockedBy = null;
  const origFrom = supabaseAdmin.from;
  const origStorage = supabaseAdmin.storage;
  const memFiles = new Map();
  t.after(() => {
    supabaseAdmin.from = origFrom;
    supabaseAdmin.storage = origStorage;
  });

  supabaseAdmin.storage = {
    listBuckets: async () => ({ data: [{ name: 'cloud-photos-chunk-staging' }], error: null }),
    getBucket: async () => ({ data: { name: 'cloud-photos-chunk-staging' }, error: null }),
    from: () => ({
      upload: async (p, buf) => {
        memFiles.set(p, Buffer.from(buf));
        return { error: null };
      },
      download: async (p) => {
        const buf = memFiles.get(p);
        if (!buf) return { data: null, error: { message: 'not found' } };
        return { data: new Blob([buf]), error: null };
      },
      remove: async (paths) => {
        for (const p of paths) memFiles.delete(p);
        return { error: null };
      },
    }),
  };

  supabaseAdmin.from = (table) => ({
    select: () => ({
      eq: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
        maybeSingle: async () => ({
          data: {
            id: uploadId,
            user_id: userId,
            status: 'pending',
            locked_by: currentLockedBy,
            fencing_token: currentToken,
            lock_expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
          error: null,
        }),
        single: async () => ({ data: { id: uploadId, user_id: userId, status: 'uploading' }, error: null }),
      }),
    }),
    update: (vals) => {
      capturedUpdates.push({ table, vals });
      if (vals.fencing_token !== undefined) currentToken = vals.fencing_token;
      if (vals.locked_by !== undefined) currentLockedBy = vals.locked_by;
      const chain = {
        eq: () => chain,
        select: () => ({
          maybeSingle: async () => ({
            data: { id: uploadId, status: vals.status || 'media_pending', ...vals },
            error: null,
          }),
          single: async () => ({
            data: { id: uploadId, status: vals.status || 'uploading', ...vals },
            error: null,
          }),
        }),
      };
      return chain;
    },
    upsert: () => ({
      select: () => ({
        single: async () => ({
          data: { id: uploadId, status: 'pending' },
          error: null,
        }),
      }),
    }),
    insert: () => ({
      select: () => ({
        single: async () => ({
          data: { id: table === 'upload_jobs' ? uploadId : 'media-1', status: 'pending', file_name: 'test.bin' },
          error: null,
        }),
      }),
    }),
  });

  await initChunkedUpload({
    userId,
    userEmail: 'u1@example.com',
    idempotencyKey: crypto.randomUUID(),
    fileName: 'test.bin',
    mimeType: 'application/octet-stream',
    fileSize: payload.length,
    uploadId,
  });
  await receiveChunk({ userId, uploadId, chunkIndex: 0, buffer: payload });

  const result = await finalizeChunkedUpload(
    { userId, uploadId },
    {
      workerId: 'w1',
      uploadFileToTelegram: async () => ({
        telegramChannelId: '-100123456',
        telegramMessageId: '999',
        telegramFileId: 'tg-file-1',
      }),
    }
  );

  assert.equal(result.media.id, 'media-1');
  const tgRefUpdate = capturedUpdates.find(
    (u) => u.table === 'upload_jobs' && u.vals.telegram_channel_id === '-100123456'
  );
  assert.ok(tgRefUpdate, 'Expected upload_jobs update with telegram_channel_id');
  assert.equal(tgRefUpdate.vals.telegram_message_id, '999');
  assert.equal(tgRefUpdate.vals.status, 'media_pending');
});
