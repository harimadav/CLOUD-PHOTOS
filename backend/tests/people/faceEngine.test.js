import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  detectAndEmbedFaces,
  cosineSimilarity,
  isFaceSizeEligible,
} from '../../src/services/faceEngineService.js';
import {
  processSingleFaceJob,
  runFaceProcessingBatch,
} from '../../src/jobs/faceProcessingWorker.js';

const POC_MODELS_DIR = path.resolve('..', 'poc', 'face-recognition', 'models');
const POC_IMAGES_DIR = path.resolve('..', 'poc', 'face-recognition', 'test-images');

test('detectAndEmbedFaces runs real CPU inference on zero, single, multi-face, and corrupted images', async () => {
  const zeroBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'zero_faces.png'));
  const zeroFaces = await detectAndEmbedFaces(zeroBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(zeroFaces.length, 0);

  const singleBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'person_a_1.jpg'));
  const singleFaces = await detectAndEmbedFaces(singleBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(singleFaces.length, 1);
  assert.equal(singleFaces[0].embedding.length, 128);
  assert.ok(singleFaces[0].bbox.x1 >= 0 && singleFaces[0].bbox.x2 <= 1);
  assert.ok(singleFaces[0].bbox.x2 > singleFaces[0].bbox.x1);
  assert.ok(singleFaces[0].confidence > 0.6 && singleFaces[0].confidence <= 1);

  const multiBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'multi_face.jpg'));
  const multiFaces = await detectAndEmbedFaces(multiBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(multiFaces.length, 1);

  const personBBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'person_b_1.jpg'));
  const personBFaces = await detectAndEmbedFaces(personBBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(personBFaces.length, 1);

  const diffSim = cosineSimilarity(singleFaces[0].embedding, personBFaces[0].embedding);
  assert.ok(diffSim < 0.4, `Expected different-person similarity < 0.4, got ${diffSim}`);

  const smallBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'person_a_small.jpg'));
  const smallFaces = await detectAndEmbedFaces(smallBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(smallFaces.length, 1);
  const sameSmallSim = cosineSimilarity(singleFaces[0].embedding, smallFaces[0].embedding);
  assert.ok(sameSmallSim > 0.5, `Expected same-person small similarity > 0.5, got ${sameSmallSim}`);

  const darkBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'person_a_dark.jpg'));
  const darkFaces = await detectAndEmbedFaces(darkBuf, { modelsDir: POC_MODELS_DIR });
  assert.equal(darkFaces.length, 1);
  const sameDarkSim = cosineSimilarity(singleFaces[0].embedding, darkFaces[0].embedding);
  assert.ok(sameDarkSim > 0.4, `Expected same-person dark similarity > 0.4, got ${sameDarkSim}`);

  const corruptedBuf = await fs.readFile(path.join(POC_IMAGES_DIR, 'corrupted.jpg'));
  await assert.rejects(() => detectAndEmbedFaces(corruptedBuf, { modelsDir: POC_MODELS_DIR }));
});

test('faceProcessingWorker processes jobs, handles empty results, and calls failFaceJob on error', async () => {
  const persisted = [];
  const failed = [];

  const okRes = await processSingleFaceJob(
    { id: 'job-1', user_id: 'u1', media_id: 'm1', fencing_token: 3 },
    {
      fetchMediaBytesForUser: async () => ({ buffer: Buffer.from('img') }),
      renewFaceJobLease: async () => true,
      detectAndEmbedFaces: async () => [],
      persistFaceResults: async (args) => {
        persisted.push(args);
        return 'COMPLETED';
      },
    }
  );
  assert.equal(okRes.outcome, 'COMPLETED');
  assert.equal(okRes.facesDetected, 0);
  assert.equal(persisted[0].fencingToken, 3);

  const errRes = await processSingleFaceJob(
    { id: 'job-2', user_id: 'u1', media_id: 'm2', fencing_token: 4 },
    {
      fetchMediaBytesForUser: async () => {
        throw new Error('Telegram download failed');
      },
      failFaceJob: async (args) => {
        failed.push(args);
        return true;
      },
    }
  );
  assert.equal(errRes.outcome, 'FAILED');
  assert.equal(failed[0].fencingToken, 4);

  const batchRes = await runFaceProcessingBatch(
    { workerId: 'w1', batchSize: 2 },
    {
      claimFaceJobs: async () => [{ id: 'job-3', user_id: 'u1', media_id: 'm3', fencing_token: 5 }],
      fetchMediaBytesForUser: async () => ({ buffer: Buffer.from('img') }),
      renewFaceJobLease: async () => true,
      detectAndEmbedFaces: async () => [],
      persistFaceResults: async () => 'SKIPPED_CONSENT_DISABLED',
    }
  );
  assert.equal(batchRes.claimed, 1);
  assert.equal(batchRes.results[0].outcome, 'SKIPPED_CONSENT_DISABLED');
});

test('isFaceSizeEligible filters <24px detections and retains >=24px detections', () => {
  assert.equal(isFaceSizeEligible(10, 13), false);
  assert.equal(isFaceSizeEligible(13, 17), false);
  assert.equal(isFaceSizeEligible(23, 24), false);
  assert.equal(isFaceSizeEligible(24, 23), false);
  assert.equal(isFaceSizeEligible(24, 24), true);
  assert.equal(isFaceSizeEligible(32, 32), true);
  assert.equal(isFaceSizeEligible(40, 40), true);
});

test('detectAndEmbedFaces processes multiple eligible >=24px faces in one image', async () => {
  const { default: sharp } = await import('sharp');
  const bufA = await sharp(await fs.readFile(path.join(POC_IMAGES_DIR, 'person_a_1.jpg'))).resize(240, 240, { fit: 'inside' }).toBuffer();
  const combined = await sharp({
    create: { width: 520, height: 260, channels: 3, background: { r: 240, g: 240, b: 240 } },
  })
    .composite([
      { input: bufA, left: 10, top: 10 },
      { input: bufA, left: 260, top: 10 },
    ])
    .jpeg()
    .toBuffer();
  const faces = await detectAndEmbedFaces(combined, { modelsDir: POC_MODELS_DIR });
  assert.equal(faces.length, 2);
});
