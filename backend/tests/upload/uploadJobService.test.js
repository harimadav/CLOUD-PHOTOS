import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertValidTransition,
  createOrResumeJob,
  persistTelegramReferences,
  markCompensationPending,
} from '../../src/services/uploadJobService.js';
import { AppError } from '../../src/utils/AppError.js';

test('assertValidTransition enforces allowed upload_jobs state machine', () => {
  assert.doesNotThrow(() => assertValidTransition('pending', 'uploading'));
  assert.doesNotThrow(() => assertValidTransition('uploading', 'media_pending'));
  assert.doesNotThrow(() => assertValidTransition('media_pending', 'completed'));
  assert.doesNotThrow(() => assertValidTransition('media_pending', 'compensation_pending'));
  assert.throws(() => assertValidTransition('completed', 'uploading'), (e) => e instanceof AppError && e.statusCode === 409);
  assert.throws(() => assertValidTransition('pending', 'completed'), (e) => e instanceof AppError && e.statusCode === 409);
});

test('createOrResumeJob handles 23505 completed replay and checksum mismatch', async () => {
  const mockDbCompleted = {
    from: () => ({
      upsert: async () => ({ error: null }),
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: '23505' } }) }) }),
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: async () => ({
              data: { id: 'job-1', status: 'completed', file_checksum: 'abc123' },
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const res = await createOrResumeJob(
    { userId: 'user-1', idempotencyKey: 'key-1', fileChecksum: 'abc123' },
    mockDbCompleted
  );
  assert.equal(res.action, 'completed');
  assert.equal(res.job.id, 'job-1');

  await assert.rejects(
    () =>
      createOrResumeJob(
        { userId: 'user-1', idempotencyKey: 'key-1', fileChecksum: 'different-hash' },
        mockDbCompleted
      ),
    (e) => e instanceof AppError && e.code === 'IDEMPOTENCY_KEY_CONFLICT'
  );
});

test('persistTelegramReferences and markCompensationPending validate inputs and transitions', async () => {
  await assert.rejects(
    () => persistTelegramReferences('job-1', 'uploading', { telegramChannelId: '', telegramMessageId: '10' }),
    (e) => e instanceof AppError && e.code === 'TELEGRAM_INVALID_RESPONSE'
  );

  const mockDb = {
    from: () => ({
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'job-1', status: 'compensation_pending' }, error: null }),
            }),
          }),
        }),
      }),
    }),
  };

  const comp = await markCompensationPending('job-1', 'DB insert failed', mockDb);
  assert.equal(comp.status, 'compensation_pending');
});
