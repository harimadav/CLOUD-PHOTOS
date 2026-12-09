import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { assignTempUploadId } from '../../src/middleware/assignTempUploadId.js';
import { detectFileSignature, computeFileSha256 } from '../../src/middleware/uploadValidator.js';
import { cleanupTempFile, isInsideTempDir, TEMP_UPLOADS_DIR } from '../../src/utils/tempFileCleanup.js';

test('assignTempUploadId generates a valid UUID', () => {
  const req = {};
  let called = false;
  assignTempUploadId(req, {}, () => {
    called = true;
  });
  assert.equal(called, true);
  assert.match(req.tempUploadId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
});

test('detectFileSignature identifies JPEG, PNG, GIF, WebP, MP4, WebM', () => {
  assert.equal(detectFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(detectFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(detectFileSignature(Buffer.from('GIF89a000000')), 'image/gif');
  assert.equal(detectFileSignature(Buffer.from('RIFF0000WEBP')), 'image/webp');
  assert.equal(detectFileSignature(Buffer.from('\x00\x00\x00\x18ftypmp42')), 'video/mp4');
  assert.equal(detectFileSignature(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])), 'video/webm');
  assert.equal(detectFileSignature(Buffer.from('plain text!!')), null);
});

test('computeFileSha256 and cleanupTempFile work safely and prevent path traversal', async () => {
  await fs.mkdir(TEMP_UPLOADS_DIR, { recursive: true });
  const tempFile = path.join(TEMP_UPLOADS_DIR, 'test-fixture.tmp');
  const content = Buffer.from('cloud-photos-test-bytes');
  await fs.writeFile(tempFile, content);

  const expectedHash = crypto.createHash('sha256').update(content).digest('hex');
  const actualHash = await computeFileSha256(tempFile);
  assert.equal(actualHash, expectedHash);

  assert.equal(isInsideTempDir(tempFile), true);
  assert.equal(isInsideTempDir(path.join(TEMP_UPLOADS_DIR, '..', 'package.json')), false);

  assert.equal(await cleanupTempFile(path.join(TEMP_UPLOADS_DIR, '..', 'package.json')), false);
  assert.equal(await cleanupTempFile(tempFile), true);
  assert.equal(await cleanupTempFile(tempFile), false);
});
