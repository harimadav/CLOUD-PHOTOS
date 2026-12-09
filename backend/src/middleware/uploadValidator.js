import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { AppError } from '../utils/AppError.js';
import { MAX_UPLOAD_BYTES } from '../config/multer.js';
import { isInsideTempDir } from '../utils/tempFileCleanup.js';

// Candidate allowlist (pending final product approval)
export const ALLOWED_MIME_TYPES = new Set([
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

export function detectFileSignature(header) {
  if (!header || header.length < 12) return null;

  // JPEG: FF D8 FF
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47
  if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) return 'image/png';
  // GIF: GIF8
  if (header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38) return 'image/gif';
  // WebP: RIFF....WEBP
  if (header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  // WebM: 1A 45 DF A3
  if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) return 'video/webm';
  // ISO BMFF (MP4 / QuickTime / HEIC / HEIF): ....ftyp
  if (header.toString('ascii', 4, 8) === 'ftyp') {
    const brand = header.toString('ascii', 8, 12).toLowerCase();
    if (brand.startsWith('heic') || brand.startsWith('heix') || brand.startsWith('mif1') || brand.startsWith('msf1')) {
      return 'image/heic';
    }
    if (brand.startsWith('qt')) return 'video/quicktime';
    return 'video/mp4';
  }

  return null;
}

export function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function uploadValidator(req, _res, next) {
  try {
    if (!req.file) {
      return next(new AppError('No file uploaded.', 400, 'FILE_REQUIRED'));
    }
    if (!req.tempUploadId || !isInsideTempDir(req.file.path)) {
      return next(new AppError('Invalid temporary upload path.', 400, 'TEMP_UPLOAD_FAILED'));
    }
    if (req.file.size === 0) {
      return next(new AppError('Uploaded file is empty.', 400, 'FILE_EMPTY'));
    }
    if (req.file.size > MAX_UPLOAD_BYTES) {
      return next(new AppError('File exceeds maximum allowed size of 50 MiB.', 400, 'FILE_TOO_LARGE'));
    }

    const declaredMime = String(req.file.mimetype || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
      return next(new AppError('Unsupported file type.', 400, 'UNSUPPORTED_FILE_TYPE'));
    }

    const handle = await fsPromises.open(req.file.path, 'r');
    const header = Buffer.alloc(12);
    try {
      await handle.read(header, 0, 12, 0);
    } finally {
      await handle.close();
    }

    const detected = detectFileSignature(header);
    const heicGroup = new Set(['image/heic', 'image/heif']);
    const mimeMatches =
      detected === declaredMime ||
      (heicGroup.has(detected) && heicGroup.has(declaredMime));

    if (!detected || !mimeMatches) {
      return next(new AppError('File content does not match declared MIME type.', 400, 'FILE_TYPE_MISMATCH'));
    }

    req.fileChecksum = await computeFileSha256(req.file.path);
    return next();
  } catch {
    return next(new AppError('Failed to validate uploaded file.', 500, 'TEMP_UPLOAD_FAILED'));
  }
}
