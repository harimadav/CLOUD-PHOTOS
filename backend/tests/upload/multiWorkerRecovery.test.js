import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  claimUploadLease,
  assertValidFencingToken,
  releaseUploadLease,
} from '../../src/services/uploadJobService.js';
import {
  initChunkedUpload,
  receiveChunk,
  finalizeChunkedUpload,
  recoverChunkedUploadSession,
} from '../../src/services/chunkedUploadService.js';
import { supabaseAdmin } from '../../src/config/supabase.js';

function createSharedMockDb(initialJob = {}) {
  const jobs = new Map();
  if (initialJob.id) {
    jobs.set(initialJob.id, {
      status: 'pending',
      locked_by: null,
      lock_expires_at: null,
      fencing_token: 0,
      media_id: null,
      ...initialJob,
    });
  }
  const memFiles = new Map();
  let failCheckpointWrite = false;
  let failStagingDelete = false;

  const db = {
    jobs,
    memFiles,
    setFailCheckpointWrite(v) {
      failCheckpointWrite = v;
    },
    setFailStagingDelete(v) {
      failStagingDelete = v;
    },
    from(table) {
      if (table === 'media') {
        return {
          insert: (row) => ({
            select: () => ({
              single: async () => ({ data: { id: 'media-1', ...row }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => {
          const filters = {};
          const chain = {
            eq(col, val) {
              filters[col] = val;
              return chain;
            },
            maybeSingle: async () => {
              const job = jobs.get(filters.id);
              if (!job) return { data: null, error: null };
              return { data: { ...job }, error: null };
            },
            single: async () => {
              const job = jobs.get(filters.id);
              if (!job) return { data: null, error: { message: 'not found' } };
              return { data: { ...job }, error: null };
            },
          };
          return chain;
        },
        insert: (row) => ({
          select: () => ({
            single: async () => {
              const id = row.id || crypto.randomUUID();
              const saved = {
                id,
                status: 'pending',
                locked_by: null,
                lock_expires_at: null,
                fencing_token: 0,
                media_id: null,
                ...row,
              };
              jobs.set(id, saved);
              return { data: { ...saved }, error: null };
            },
          }),
        }),
        upsert: (row) => ({
          select: () => ({
            single: async () => {
              const id = row.id || crypto.randomUUID();
              const existing = jobs.get(id) || {
                id,
                status: 'pending',
                locked_by: null,
                lock_expires_at: null,
                fencing_token: 0,
                media_id: null,
              };
              const saved = { ...existing, ...row, id };
              jobs.set(id, saved);
              return { data: { ...saved }, error: null };
            },
          }),
        }),
        update: (vals) => {
          const filters = {};
          const applyUpdate = () => {
            const job = jobs.get(filters.id);
            if (!job) return null;
            if (filters.fencing_token !== undefined && Number(job.fencing_token || 0) !== Number(filters.fencing_token)) {
              return null;
            }
            if (filters.locked_by !== undefined && job.locked_by !== filters.locked_by) {
              return null;
            }
            if (filters.status !== undefined && job.status !== filters.status) {
              return null;
            }
            const updated = { ...job, ...vals };
            jobs.set(filters.id, updated);
            return { ...updated };
          };
          const chain = {
            eq(col, val) {
              filters[col] = val;
              return chain;
            },
            then(resolve, reject) {
              try {
                const updated = applyUpdate();
                resolve({ data: updated, error: null });
              } catch (e) {
                if (reject) reject(e);
              }
            },
            select: () => ({
              maybeSingle: async () => ({ data: applyUpdate(), error: null }),
              single: async () => {
                const updated = applyUpdate();
                if (!updated) return { data: null, error: { message: 'no rows' } };
                return { data: updated, error: null };
              },
            }),
          };
          return chain;
        },
      };
    },
    storage: {
      listBuckets: async () => ({ data: [{ name: 'cloud-photos-chunk-staging' }], error: null }),
      from: () => ({
        upload: async (p, buf) => {
          if (failCheckpointWrite && p.endsWith('session.json')) {
            return { error: { message: 'simulated checkpoint write failure' } };
          }
          memFiles.set(p, Buffer.from(buf));
          return { error: null };
        },
        download: async (p) => {
          const buf = memFiles.get(p);
          if (!buf) return { data: null, error: { message: 'not found' } };
          return { data: new Blob([buf]), error: null };
        },
        remove: async (paths) => {
          if (failStagingDelete) {
            return { error: { message: 'simulated staging delete failure' } };
          }
          for (const p of paths) memFiles.delete(p);
          return { error: null };
        },
      }),
    },
  };
  return db;
}

test('two workers claiming same upload: only one valid owner at a time', async () => {
  const jobId = crypto.randomUUID();
  const db = createSharedMockDb({ id: jobId, user_id: 'u1' });

  const leaseA = await claimUploadLease({ jobId, userId: 'u1', workerId: 'worker-A', leaseMs: 10_000 }, db);
  assert.equal(leaseA.locked_by, 'worker-A');
  assert.equal(leaseA.fencing_token, 1);

  await assert.rejects(
    () => claimUploadLease({ jobId, userId: 'u1', workerId: 'worker-B', leaseMs: 10_000 }, db),
    /locked by another worker/
  );
});

test('expired lease recovery and stale fencing token rejection', async () => {
  const jobId = crypto.randomUUID();
  const db = createSharedMockDb({
    id: jobId,
    user_id: 'u1',
    locked_by: 'worker-A',
    lock_expires_at: new Date(Date.now() - 5_000).toISOString(),
    fencing_token: 1,
  });

  const leaseB = await claimUploadLease({ jobId, userId: 'u1', workerId: 'worker-B', leaseMs: 10_000 }, db);
  assert.equal(leaseB.locked_by, 'worker-B');
  assert.equal(leaseB.fencing_token, 2);

  await assert.rejects(
    () => assertValidFencingToken({ jobId, workerId: 'worker-A', fencingToken: 1 }, db),
    /Stale fencing token/
  );
});

test('worker restart recovery, duplicate chunk, concurrent/duplicate finalize, and cross-user rejection', async (t) => {
  const db = createSharedMockDb();
  const origFrom = supabaseAdmin.from;
  const origStorage = supabaseAdmin.storage;
  t.after(() => {
    supabaseAdmin.from = origFrom;
    supabaseAdmin.storage = origStorage;
  });
  supabaseAdmin.from = db.from.bind(db);
  supabaseAdmin.storage = db.storage;

  const payload = Buffer.from('chunk-data-0123456789');

  const { uploadId } = await initChunkedUpload({
    userId: 'u1',
    userEmail: 'u1@example.com',
    idempotencyKey: crypto.randomUUID(),
    fileName: 'recover.bin',
    mimeType: 'application/octet-stream',
    fileSize: payload.length,
  });

  const r1 = await receiveChunk({ userId: 'u1', uploadId, chunkIndex: 0, buffer: payload });
  assert.equal(r1.duplicate, false);

  const rDup = await receiveChunk({ userId: 'u1', uploadId, chunkIndex: 0, buffer: payload });
  assert.equal(rDup.duplicate, true);

  // Cross-user access rejection
  await assert.rejects(
    () => recoverChunkedUploadSession({ userId: 'u2', uploadId, workerId: 'worker-B' }, db),
    /not found/
  );

  // Worker B recovers from durable state
  const recovered = await recoverChunkedUploadSession({ userId: 'u1', uploadId, workerId: 'worker-B' }, db);
  assert.deepEqual(recovered.receivedChunks, [0]);
  assert.deepEqual(recovered.stagedChunks, [0]);

  // Concurrent finalize requests: one succeeds, second is rejected or idempotent
  const [res1, res2] = await Promise.allSettled([
    finalizeChunkedUpload(
      { userId: 'u1', uploadId },
      {
        workerId: 'worker-B',
        uploadFileToTelegram: async () => ({
          telegramChannelId: '-1001',
          telegramMessageId: '42',
          telegramFileId: 'tg-42',
        }),
      }
    ),
    finalizeChunkedUpload(
      { userId: 'u1', uploadId },
      {
        workerId: 'worker-C',
        uploadFileToTelegram: async () => ({
          telegramChannelId: '-1001',
          telegramMessageId: '42',
          telegramFileId: 'tg-42',
        }),
      }
    ),
  ]);
  const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
  assert.ok(fulfilled.length >= 1, 'At least one finalize must succeed');

  // Duplicate finalize after completion returns idempotent completed response
  const dupFinalize = await finalizeChunkedUpload({ userId: 'u1', uploadId }, { workerId: 'worker-B' });
  assert.equal(dupFinalize.duplicate, true);
  assert.equal(dupFinalize.media.id, 'media-1');
});

test('checkpoint persistence failure and staging deletion failure handling', async (t) => {
  const db = createSharedMockDb();
  const origFrom = supabaseAdmin.from;
  const origStorage = supabaseAdmin.storage;
  t.after(() => {
    supabaseAdmin.from = origFrom;
    supabaseAdmin.storage = origStorage;
  });
  supabaseAdmin.from = db.from.bind(db);
  supabaseAdmin.storage = db.storage;

  db.setFailCheckpointWrite(true);
  await assert.rejects(
    () =>
      initChunkedUpload({
        userId: 'u1',
        userEmail: 'u1@example.com',
        idempotencyKey: crypto.randomUUID(),
        fileName: 'fail.bin',
        mimeType: 'application/octet-stream',
        fileSize: 10,
      }),
    /Failed to persist upload checkpoint/
  );
  db.setFailCheckpointWrite(false);

  // Staging deletion failure during finalize does not crash completed upload
  const payload = Buffer.from('0123456789');
  const { uploadId } = await initChunkedUpload({
    userId: 'u1',
    userEmail: 'u1@example.com',
    idempotencyKey: crypto.randomUUID(),
    fileName: 'del-fail.bin',
    mimeType: 'application/octet-stream',
    fileSize: payload.length,
  });
  await receiveChunk({ userId: 'u1', uploadId, chunkIndex: 0, buffer: payload });
  db.setFailStagingDelete(true);
  const fin = await finalizeChunkedUpload(
    { userId: 'u1', uploadId },
    {
      workerId: 'worker-A',
      uploadFileToTelegram: async () => ({
        telegramChannelId: '-1001',
        telegramMessageId: '99',
        telegramFileId: 'tg-99',
      }),
    }
  );
  assert.equal(fin.media.id, 'media-1');
  await releaseUploadLease({ jobId: uploadId, workerId: 'worker-A', fencingToken: 1 }, db);
});

test('atomic fencing blocks stale worker status transition, telegram ref persistence, and lease release', async () => {
  const { transitionJobStatus, persistTelegramReferences } = await import(
    '../../src/services/uploadJobService.js'
  );
  const jobId = crypto.randomUUID();
  const db = createSharedMockDb({
    id: jobId,
    user_id: 'u1',
    status: 'pending',
    locked_by: 'worker-B',
    lock_expires_at: new Date(Date.now() + 30_000).toISOString(),
    fencing_token: 2,
  });

  // E. Stale fencing token cannot update upload status
  await assert.rejects(
    () => transitionJobStatus(jobId, 'pending', 'uploading', {}, db, { workerId: 'worker-A', fencingToken: 1 }),
    /Failed to update upload job status/
  );

  // F. Stale worker cannot persist Telegram references
  db.jobs.get(jobId).status = 'uploading';
  await assert.rejects(
    () =>
      persistTelegramReferences(
        jobId,
        'uploading',
        { telegramChannelId: '-1001', telegramMessageId: '77' },
        db,
        { workerId: 'worker-A', fencingToken: 1 }
      ),
    /Failed to update upload job status/
  );

  // J. A worker cannot release another worker's lease
  await releaseUploadLease({ jobId, workerId: 'worker-A', fencingToken: 1 }, db);
  assert.equal(db.jobs.get(jobId).locked_by, 'worker-B');
  assert.equal(db.jobs.get(jobId).fencing_token, 2);
});

test('zero-row conditional update rejects claimer and concurrent chunk reception preserves checkpoint', async (t) => {
  const jobId = crypto.randomUUID();
  const db = createSharedMockDb({ id: jobId, user_id: 'u1', fencing_token: 0 });
  // B. Simulate conditional update affecting zero rows (fencing_token race)
  const origFrom = db.from.bind(db);
  db.from = (table) => {
    const ops = origFrom(table);
    if (table === 'upload_jobs') {
      const origUpdate = ops.update;
      ops.update = (vals) => {
        const chain = origUpdate(vals);
        const origSelect = chain.select;
        chain.select = () => ({
          maybeSingle: async () => ({ data: null, error: null }),
          single: origSelect().single,
        });
        return chain;
      };
    }
    return ops;
  };
  await assert.rejects(
    () => claimUploadLease({ jobId, userId: 'u1', workerId: 'worker-A' }, db),
    /Concurrent lease claim detected/
  );

  // H. Two workers concurrently receiving chunks serialize via lease without losing checkpoint state
  const sharedDb = createSharedMockDb();
  const prevFrom = supabaseAdmin.from;
  const prevStorage = supabaseAdmin.storage;
  t.after(() => {
    supabaseAdmin.from = prevFrom;
    supabaseAdmin.storage = prevStorage;
  });
  supabaseAdmin.from = sharedDb.from.bind(sharedDb);
  supabaseAdmin.storage = sharedDb.storage;

  const { uploadId } = await initChunkedUpload({
    userId: 'u1',
    userEmail: 'u1@example.com',
    idempotencyKey: crypto.randomUUID(),
    fileName: 'concurrent-chunks.bin',
    mimeType: 'application/octet-stream',
    fileSize: 10,
    chunkSize: 5,
  });

  const c0 = receiveChunk({ userId: 'u1', uploadId, chunkIndex: 0, buffer: Buffer.from('01234') }, { workerId: 'wA' });
  const c1 = receiveChunk({ userId: 'u1', uploadId, chunkIndex: 1, buffer: Buffer.from('56789') }, { workerId: 'wB' });
  const results = await Promise.allSettled([c0, c1]);
  // At least one succeeds; if the other hit UPLOAD_LOCKED, retry succeeds and preserves both chunks
  if (results[1].status === 'rejected') {
    await receiveChunk({ userId: 'u1', uploadId, chunkIndex: 1, buffer: Buffer.from('56789') }, { workerId: 'wB' });
  }
  const recovered = await recoverChunkedUploadSession({ userId: 'u1', uploadId, workerId: 'wC' }, sharedDb);
  assert.deepEqual(recovered.receivedChunks, [0, 1]);
});
