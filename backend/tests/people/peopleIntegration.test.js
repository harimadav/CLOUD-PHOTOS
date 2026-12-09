import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getPeopleConsentStatus,
  enablePeopleConsent,
  withdrawPeopleConsent,
} from '../../src/services/peopleConsentService.js';
import {
  enqueueFaceJobForMedia,
  claimFaceJobs,
  renewFaceJobLease,
  failFaceJob,
  recoverExpiredFaceJobs,
  persistFaceResults,
} from '../../src/services/faceJobService.js';
import {
  enqueueInitialPeopleScan,
  getPeopleScanStatus,
} from '../../src/services/peopleScanService.js';

function createMockDb({
  profile = { people_enabled: true, people_consent_at: '2026-12-04T00:00:00Z' },
  mediaRows = [],
  jobRows = [],
  rpcHandler = async () => ({ data: null, error: null }),
} = {}) {
  return {
    from(table) {
      if (table === 'profiles') {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: profile, error: null }),
                };
              },
            };
          },
        };
      }
      if (table === 'media') {
        return {
          select() {
            const chain = {
              eq() { return chain; },
              order() { return chain; },
              range: async () => ({ data: mediaRows, error: null }),
            };
            return chain;
          },
        };
      }
      if (table === 'faces') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async () => ({ data: [], error: null }),
        };
        return chain;
      }
      if (table === 'face_processing_jobs') {
        return {
          select() {
            return {
              eq: async () => ({ data: jobRows, error: null }),
            };
          },
          upsert(rows) {
            return {
              select() {
                if (Array.isArray(rows)) {
                  return Promise.resolve({ data: rows.map((_, i) => ({ id: `job-${i}` })), error: null });
                }
                return {
                  maybeSingle: async () => ({ data: { id: 'job-1', status: 'pending' }, error: null }),
                };
              },
            };
          },
          update() {
            const chain = {
              eq: () => chain,
              in: () => chain,
              select: async () => ({ data: [], error: null }),
            };
            return chain;
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
    rpc: rpcHandler,
  };
}

test('peopleConsentService retrieves, enables, and withdraws consent', async () => {
  await assert.rejects(() => getPeopleConsentStatus(null), { statusCode: 401 });

  const db = createMockDb({
    rpcHandler: async (fn, args) => {
      if (fn === 'enable_people_consent') {
        assert.equal(args.p_user_id, 'user-1');
        return { data: [{ people_enabled: true, people_consent_at: '2026-12-04T10:00:00Z' }], error: null };
      }
      if (fn === 'withdraw_people_consent') {
        assert.equal(args.p_user_id, 'user-1');
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
  });

  const status = await getPeopleConsentStatus('user-1', db);
  assert.equal(status.peopleEnabled, true);

  const enabled = await enablePeopleConsent('user-1', db);
  assert.equal(enabled.peopleEnabled, true);

  const withdrawn = await withdrawPeopleConsent('user-1', db);
  assert.equal(withdrawn.peopleEnabled, false);
  assert.equal(withdrawn.peopleConsentAt, null);
});

test('enqueueFaceJobForMedia excludes videos, trashed media, and disabled consent', async () => {
  const dbEnabled = createMockDb({ profile: { people_enabled: true } });
  const dbDisabled = createMockDb({ profile: { people_enabled: false } });

  const videoRes = await enqueueFaceJobForMedia(
    { userId: 'u1', mediaId: 'm1', mediaType: 'video', status: 'active' },
    dbEnabled
  );
  assert.equal(videoRes.enqueued, false);
  assert.equal(videoRes.reason, 'UNSUPPORTED_MEDIA_TYPE');

  const trashedRes = await enqueueFaceJobForMedia(
    { userId: 'u1', mediaId: 'm2', mediaType: 'photo', status: 'trashed' },
    dbEnabled
  );
  assert.equal(trashedRes.enqueued, false);
  assert.equal(trashedRes.reason, 'MEDIA_INACTIVE');

  const disabledRes = await enqueueFaceJobForMedia(
    { userId: 'u1', mediaId: 'm3', mediaType: 'photo', status: 'active' },
    dbDisabled
  );
  assert.equal(disabledRes.enqueued, false);
  assert.equal(disabledRes.reason, 'CONSENT_DISABLED');

  const okRes = await enqueueFaceJobForMedia(
    { userId: 'u1', mediaId: 'm4', mediaType: 'photo', status: 'active' },
    dbEnabled
  );
  assert.equal(okRes.enqueued, true);
  assert.equal(okRes.reason, 'ENQUEUED');
});

test('faceJobService delegates claim, renew, fail, recover, and persist to RPCs', async () => {
  const calls = [];
  const db = createMockDb({
    rpcHandler: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'claim_face_jobs') return { data: [{ id: 'j1', fencing_token: 1 }], error: null };
      if (fn === 'renew_face_job_lease') return { data: true, error: null };
      if (fn === 'fail_face_job') return { data: true, error: null };
      if (fn === 'recover_expired_face_jobs') return { data: 2, error: null };
      if (fn === 'persist_face_results') return { data: 'COMPLETED', error: null };
      return { data: null, error: null };
    },
  });

  const claimed = await claimFaceJobs({ workerId: 'w1', limit: 5 }, db);
  assert.equal(claimed.length, 1);
  assert.equal(await renewFaceJobLease({ jobId: 'j1', fencingToken: 1 }, db), true);
  assert.equal(await failFaceJob({ jobId: 'j1', fencingToken: 1, errorMessage: 'err' }, db), true);
  assert.equal(await recoverExpiredFaceJobs(db), 2);
  assert.equal(await persistFaceResults({ jobId: 'j1', fencingToken: 1, faces: [] }, db), 'COMPLETED');
  assert.equal(calls.length, 5);
});

test('peopleScanService requires consent and counts job statuses', async () => {
  const dbDisabled = createMockDb({ profile: { people_enabled: false } });
  await assert.rejects(() => enqueueInitialPeopleScan('u1', {}, dbDisabled), { statusCode: 403 });

  const dbEnabled = createMockDb({
    profile: { people_enabled: true, people_consent_at: '2026-12-04T00:00:00Z' },
    mediaRows: [{ id: 'm1' }, { id: 'm2' }],
    jobRows: [{ status: 'pending' }, { status: 'completed' }, { status: 'failed' }],
  });

  const scanRes = await enqueueInitialPeopleScan('u1', {}, dbEnabled);
  assert.equal(scanRes.totalEligible, 2);
  assert.equal(scanRes.newlyEnqueued, 2);

  const statusRes = await getPeopleScanStatus('u1', dbEnabled);
  assert.equal(statusRes.counts.total, 3);
  assert.equal(statusRes.counts.pending, 1);
  assert.equal(statusRes.counts.completed, 1);
  assert.equal(statusRes.counts.failed, 1);
});

test('enqueueInitialPeopleScan paginates across multiple batches and handles duplicate skips', async () => {
  const allMedia = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
  const db = {
    from(table) {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { people_enabled: true, people_consent_at: '2026-12-04T00:00:00Z' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'media') {
        return {
          select: () => {
            const chain = {
              eq: () => chain,
              order: () => chain,
              range: async (from, to) => ({ data: allMedia.slice(from, to + 1), error: null }),
            };
            return chain;
          },
        };
      }
      if (table === 'faces') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async () => ({ data: [], error: null }),
        };
        return chain;
      }
      if (table === 'faces') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async () => ({ data: [], error: null }),
        };
        return chain;
      }
      if (table === 'face_processing_jobs') {
        return {
          upsert: (rows) => ({
            select: () => {
              if (Array.isArray(rows)) {
                return Promise.resolve({ data: rows.slice(0, 1).map((r) => ({ id: r.media_id })), error: null });
              }
              return { maybeSingle: async () => ({ data: null, error: null }) };
            },
          }),
          update: () => {
            const chain = {
              eq: () => chain,
              in: () => chain,
              select: async () => ({ data: [], error: null }),
            };
            return chain;
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const scanRes = await enqueueInitialPeopleScan('u1', { batchSize: 2 }, db);
  assert.equal(scanRes.totalEligible, 3);
  assert.equal(scanRes.newlyEnqueued, 2);

  const dupRes = await enqueueFaceJobForMedia(
    { userId: 'u1', mediaId: 'm1', mediaType: 'photo', status: 'active' },
    db
  );
  assert.equal(dupRes.enqueued, false);
  assert.equal(dupRes.reason, 'DUPLICATE_SKIPPED');
});
