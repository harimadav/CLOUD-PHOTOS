import test from 'node:test';
import assert from 'node:assert/strict';

const MAX_UPLOAD_BYTES = 52_428_800;
const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

function validateUploadFile(file) {
  if (!file) return 'No file selected.';
  if (file.size === 0) return 'File is empty (0 bytes).';
  if (file.size > MAX_UPLOAD_BYTES) return 'File exceeds the 50 MiB maximum limit.';
  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
    return `Unsupported file type (${mime || 'unknown'}).`;
  }
  return null;
}

test('validateUploadFile accepts valid photo/video within 50 MiB', () => {
  assert.equal(validateUploadFile({ size: 1024, type: 'image/jpeg' }), null);
  assert.equal(validateUploadFile({ size: MAX_UPLOAD_BYTES, type: 'video/mp4' }), null);
});

test('validateUploadFile rejects empty, >50 MiB, and unsupported MIME types', () => {
  assert.match(validateUploadFile({ size: 0, type: 'image/jpeg' }), /empty/i);
  assert.match(validateUploadFile({ size: MAX_UPLOAD_BYTES + 1, type: 'image/png' }), /50 MiB/i);
  assert.match(validateUploadFile({ size: 512, type: 'text/plain' }), /Unsupported/i);
});
