import test from 'node:test';
import assert from 'node:assert/strict';
import { runTrashCleanup } from '../../src/jobs/trashCleanupJob.js';

function makeMockDb({ expiredRows = [] } = {}) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          not: () => ({
            lte: () => ({
              order: () => ({
                limit: async () => ({
                  data: expiredRows,
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }),
  };
}

test('runTrashCleanup returns zero counts when no eligible records exist', async () => {
  const db = makeMockDb({ expiredRows: [] });
  const summary = await runTrashCleanup({ batchSize: 10 }, db);

  assert.equal(summary.discovered, 0);
  assert.equal(summary.deleted, 0);
  assert.equal(summary.staleRecovered, 0);
  assert.equal(summary.failed, 0);
  assert.equal(summary.floodWaitHit, false);
});

test('runTrashCleanup deletes expired trashed records and skips stale deleting recovery', async () => {
  const expiredRows = [{ id: 'm1', user_id: 'u1', status: 'trashed' }];
  const db = makeMockDb({ expiredRows });

  const deletedIds = [];
  const summary = await runTrashCleanup(
    { batchSize: 10, concurrency: 2 },
    db,
    {
      permanentlyDeleteUserMedia: async ({ mediaId }) => {
        deletedIds.push(mediaId);
        return { deleted: true, id: mediaId };
      },
    }
  );

  assert.equal(summary.discovered, 1);
  assert.equal(summary.deleted, 1);
  assert.equal(summary.staleCount, 0);
  assert.equal(summary.staleRecovered, 0);
  assert.equal(summary.failed, 0);
  assert.deepEqual(deletedIds, ['m1']);
});

test('runTrashCleanup stops batch on TELEGRAM_FLOOD_WAIT', async () => {
  const expiredRows = [
    { id: 'm1', user_id: 'u1', status: 'trashed' },
    { id: 'm2', user_id: 'u1', status: 'trashed' },
  ];
  const db = makeMockDb({ expiredRows });

  const summary = await runTrashCleanup(
    { batchSize: 10, concurrency: 1 },
    db,
    {
      permanentlyDeleteUserMedia: async ({ mediaId }) => {
        if (mediaId === 'm1') {
          const err = new Error('Rate limit');
          err.code = 'TELEGRAM_FLOOD_WAIT';
          err.retryAfterSeconds = 120;
          throw err;
        }
        return { deleted: true, id: mediaId };
      },
    }
  );

  assert.equal(summary.floodWaitHit, true);
  assert.equal(summary.retryAfterSeconds, 120);
  assert.equal(summary.failed, 1);
  assert.equal(summary.deleted, 0);
});
