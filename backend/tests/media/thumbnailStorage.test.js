import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  THUMBNAIL_BUCKET,
  buildMediaThumbnailPath,
  extractVideoFrameBuffer,
  generateAndUploadMediaThumbnail,
} from '../../src/services/thumbnailStorageService.js';

function createMockDb({ uploadError = null } = {}) {
  const uploads = [];
  const updates = [];
  return {
    uploads,
    updates,
    storage: {
      listBuckets: async () => ({ data: [{ name: THUMBNAIL_BUCKET }], error: null }),
      from: () => ({
        upload: async (path, buf, opts) => {
          uploads.push({ path, size: buf.length, contentType: opts.contentType });
          return { error: uploadError };
        },
      }),
    },
    from: () => ({
      update: (payload) => ({
        eq: () => ({
          eq: async () => {
            updates.push(payload);
            return { error: null };
          },
        }),
      }),
    }),
  };
}

test('generateAndUploadMediaThumbnail generates WebP thumbnail for photos', async () => {
  const imgBuf = await sharp({
    create: { width: 600, height: 400, channels: 3, background: { r: 100, g: 150, b: 200 } },
  })
    .jpeg()
    .toBuffer();
  const db = createMockDb();

  const result = await generateAndUploadMediaThumbnail(
    { userId: 'u1', mediaId: 'm1', buffer: imgBuf, mimeType: 'image/jpeg' },
    db
  );

  assert.equal(result, buildMediaThumbnailPath('u1', 'm1'));
  assert.equal(db.uploads.length, 1);
  assert.equal(db.uploads[0].contentType, 'image/webp');
  assert.equal(db.updates[0].thumbnail_status, 'ready');
});

test('generateAndUploadMediaThumbnail extracts frame and uploads WebP thumbnail for videos', async () => {
  const frameBuf = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 50, g: 180, b: 90 } },
  })
    .png()
    .toBuffer();
  const db = createMockDb();

  const result = await generateAndUploadMediaThumbnail(
    { userId: 'u1', mediaId: 'v1', buffer: Buffer.from('fake-mp4'), mimeType: 'video/mp4' },
    db,
    { extractVideoFrameBuffer: async () => frameBuf }
  );

  assert.equal(result, buildMediaThumbnailPath('u1', 'v1'));
  assert.equal(db.uploads.length, 1);
  assert.equal(db.uploads[0].contentType, 'image/webp');
  assert.equal(db.updates[0].thumbnail_status, 'ready');
});

test('generateAndUploadMediaThumbnail skips unsupported MIME types and propagates storage errors', async () => {
  const db = createMockDb();
  const skipped = await generateAndUploadMediaThumbnail(
    { userId: 'u1', mediaId: 'd1', buffer: Buffer.from('pdf'), mimeType: 'application/pdf' },
    db
  );
  assert.equal(skipped, null);

  const imgBuf = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .jpeg()
    .toBuffer();
  const failDb = createMockDb({ uploadError: { message: 'bucket full' } });
  await assert.rejects(
    () =>
      generateAndUploadMediaThumbnail(
        { userId: 'u1', mediaId: 'm2', buffer: imgBuf, mimeType: 'image/jpeg' },
        failDb
      ),
    /Thumbnail storage upload failed/
  );
});

test('extractVideoFrameBuffer rejects empty video buffers', async () => {
  await assert.rejects(() => extractVideoFrameBuffer(Buffer.alloc(0)), /Video buffer is empty/);
});
