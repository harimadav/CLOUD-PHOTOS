import fs from 'node:fs/promises';
import path from 'node:path';

export const TEMP_UPLOADS_DIR = path.resolve(process.cwd(), 'tmp-uploads');

export function isInsideTempDir(targetPath) {
  if (!targetPath) return false;
  const resolved = path.resolve(targetPath);
  const relative = path.relative(TEMP_UPLOADS_DIR, resolved);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function cleanupTempFile(filePath) {
  if (!filePath || !isInsideTempDir(filePath)) {
    return false;
  }

  try {
    await fs.unlink(path.resolve(filePath));
    return true;
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return false;
    }
    throw err;
  }
}
