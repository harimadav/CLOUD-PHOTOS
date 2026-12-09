import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import { authenticate } from '../../src/middleware/authenticate.js';
import { assignTempUploadId } from '../../src/middleware/assignTempUploadId.js';
import { handleSingleFileUpload, MAX_UPLOAD_BYTES } from '../../src/config/multer.js';
import { uploadValidator } from '../../src/middleware/uploadValidator.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { cleanupTempFile, TEMP_UPLOADS_DIR } from '../../src/utils/tempFileCleanup.js';

function createTestApp(bypassAuth = false) {
  const app = express();
  const authMw = bypassAuth
    ? (req, _res, next) => {
        req.user = { id: '00000000-0000-0000-0000-000000000001', email: 'test@example.com' };
        next();
      }
    : authenticate;

  app.post(
    '/test-upload',
    authMw,
    assignTempUploadId,
    handleSingleFileUpload,
    uploadValidator,
    async (req, res) => {
      const result = {
        tempUploadId: req.tempUploadId,
        fileChecksum: req.fileChecksum,
        size: req.file.size,
      };
      await cleanupTempFile(req.file.path);
      res.status(200).json({ success: true, data: result });
    }
  );

  app.use(errorHandler);
  return app;
}

test('unauthenticated request is rejected with 401 before writing to tmp-uploads', async () => {
  const app = createTestApp(false);
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/jpeg' }), 'a.jpg');
    const res = await fetch(`http://localhost:${port}/test-upload`, { method: 'POST', body: form });
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});

test('valid JPEG, empty file, MIME mismatch, unexpected field, and >50MiB file are handled correctly', async () => {
  const app = createTestApp(true);
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://localhost:${port}/test-upload`;

  try {
    // 1. Valid JPEG
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const validForm = new FormData();
    validForm.append('file', new Blob([jpegBytes], { type: 'image/jpeg' }), 'photo.jpg');
    const validRes = await fetch(baseUrl, { method: 'POST', body: validForm });
    assert.equal(validRes.status, 200);
    const validBody = await validRes.json();
    assert.equal(validBody.data.size, 12);
    assert.ok(validBody.data.fileChecksum);

    // 2. Empty file
    const emptyForm = new FormData();
    emptyForm.append('file', new Blob([], { type: 'image/jpeg' }), 'empty.jpg');
    const emptyRes = await fetch(baseUrl, { method: 'POST', body: emptyForm });
    assert.equal(emptyRes.status, 400);
    assert.equal((await emptyRes.json()).error.code, 'FILE_EMPTY');

    // 3. MIME/signature mismatch
    const mismatchForm = new FormData();
    mismatchForm.append('file', new Blob([Buffer.from('not-a-jpeg-file')], { type: 'image/jpeg' }), 'fake.jpg');
    const mismatchRes = await fetch(baseUrl, { method: 'POST', body: mismatchForm });
    assert.equal(mismatchRes.status, 400);
    assert.equal((await mismatchRes.json()).error.code, 'FILE_TYPE_MISMATCH');

    // 4. Unexpected field
    const badFieldForm = new FormData();
    badFieldForm.append('photo', new Blob([jpegBytes], { type: 'image/jpeg' }), 'photo.jpg');
    const badFieldRes = await fetch(baseUrl, { method: 'POST', body: badFieldForm });
    assert.equal(badFieldRes.status, 400);
    assert.equal((await badFieldRes.json()).error.code, 'UNEXPECTED_FILE_FIELD');

    // 5. > 50 MiB
    const overLimitForm = new FormData();
    overLimitForm.append('file', new Blob([Buffer.alloc(MAX_UPLOAD_BYTES + 1)], { type: 'image/jpeg' }), 'big.jpg');
    const overRes = await fetch(baseUrl, { method: 'POST', body: overLimitForm });
    assert.equal(overRes.status, 400);
    assert.equal((await overRes.json()).error.code, 'FILE_TOO_LARGE');
  } finally {
    server.close();
    // Clean up any leftover temp files from failed validation tests
    const files = await fs.readdir(TEMP_UPLOADS_DIR).catch(() => []);
    for (const f of files) {
      await fs.unlink(`${TEMP_UPLOADS_DIR}/${f}`).catch(() => {});
    }
  }
});
