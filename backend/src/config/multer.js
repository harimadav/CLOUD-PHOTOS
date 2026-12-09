import fs from 'node:fs';
import multer from 'multer';
import { AppError } from '../utils/AppError.js';
import { TEMP_UPLOADS_DIR } from '../utils/tempFileCleanup.js';

export const MAX_UPLOAD_BYTES = 52_428_800; // 50 MiB

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      fs.mkdirSync(TEMP_UPLOADS_DIR, { recursive: true });
      cb(null, TEMP_UPLOADS_DIR);
    } catch (err) {
      cb(err);
    }
  },
  filename(req, _file, cb) {
    if (!req.tempUploadId) {
      cb(new AppError('Temporary upload ID missing', 500, 'TEMP_UPLOAD_FAILED'));
      return;
    }
    cb(null, `${req.tempUploadId}.tmp`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export function handleSingleFileUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('File exceeds maximum allowed size of 50 MiB.', 400, 'FILE_TOO_LARGE'));
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
        return next(new AppError('Unexpected or multiple file fields.', 400, 'UNEXPECTED_FILE_FIELD'));
      }
      return next(new AppError('Invalid multipart upload request.', 400, 'INVALID_MULTIPART_REQUEST'));
    }

    if (err instanceof AppError) return next(err);
    return next(new AppError('Temporary file upload failed.', 500, 'TEMP_UPLOAD_FAILED'));
  });
}
