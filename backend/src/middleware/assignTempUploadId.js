import crypto from 'node:crypto';

export function assignTempUploadId(req, _res, next) {
  req.tempUploadId = crypto.randomUUID();
  next();
}
