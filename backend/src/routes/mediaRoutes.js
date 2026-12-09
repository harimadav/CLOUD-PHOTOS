import express, { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  getStreamCookieName,
  parseCookies,
  verifyStreamSessionToken,
} from '../services/streamSessionService.js';
import { assignTempUploadId } from '../middleware/assignTempUploadId.js';
import { handleSingleFileUpload } from '../config/multer.js';
import { uploadValidator } from '../middleware/uploadValidator.js';
import {
  uploadMedia,
  initChunkedUploadHandler,
  uploadChunkHandler,
  getChunkedUploadStatusHandler,
  completeChunkedUploadHandler,
} from '../controllers/mediaUploadController.js';
import {
  listMedia,
  getMediaById,
  toggleFavorite,
  trashMedia,
  restoreMedia,
  deleteMedia,
  bulkTrashMedia,
  bulkRestoreMedia,
  bulkDeleteMedia,
} from '../controllers/mediaMetadataController.js';
import {
  getMediaContent,
  issueStreamSession,
  downloadMedia,
  getMediaThumbnail,
  bulkDownloadMedia,
} from '../controllers/mediaDeliveryController.js';

const router = Router();

router.get('/', authenticate, listMedia);
router.post('/bulk/trash', authenticate, bulkTrashMedia);
router.post('/bulk/restore', authenticate, bulkRestoreMedia);
router.post('/bulk/delete', authenticate, bulkDeleteMedia);
router.post('/bulk/download', authenticate, bulkDownloadMedia);
router.get('/:id', authenticate, getMediaById);
router.patch('/:id/favorite', authenticate, toggleFavorite);
router.post('/:id/trash', authenticate, trashMedia);
router.post('/:id/restore', authenticate, restoreMedia);
router.delete('/:id', authenticate, deleteMedia);
function authenticateMediaContent(req, res, next) {
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return authenticate(req, res, next);
  }
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[getStreamCookieName(req.params.id)];
    const session = verifyStreamSessionToken({ token, expectedMediaId: req.params.id });
    req.user = { id: session.userId };
    return next();
  } catch (err) {
    return next(err);
  }
}

router.post('/:id/stream-session', authenticate, issueStreamSession);
router.get('/:id/content', authenticateMediaContent, getMediaContent);
router.get('/:id/download', authenticate, downloadMedia);
router.get('/:id/thumbnail', authenticate, getMediaThumbnail);

router.post(
  '/upload',
  authenticate,
  assignTempUploadId,
  handleSingleFileUpload,
  uploadValidator,
  uploadMedia
);

router.post('/upload/init', authenticate, initChunkedUploadHandler);
router.put(
  '/upload/:uploadId/chunk',
  authenticate,
  express.raw({ type: 'application/octet-stream', limit: '25mb' }),
  uploadChunkHandler
);
router.get('/upload/:uploadId/status', authenticate, getChunkedUploadStatusHandler);
router.post('/upload/:uploadId/complete', authenticate, completeChunkedUploadHandler);

export default router;
