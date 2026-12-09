import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  listAlbums,
  createAlbum,
  getAlbumById,
  updateAlbum,
  deleteAlbum,
  addAlbumMedia,
  removeAlbumMedia,
} from '../controllers/albumController.js';

const router = Router();

router.use(authenticate);

router.get('/', listAlbums);
router.post('/', createAlbum);
router.get('/:id', getAlbumById);
router.patch('/:id', updateAlbum);
router.delete('/:id', deleteAlbum);
router.post('/:id/media', addAlbumMedia);
router.delete('/:id/media/:mediaId', removeAlbumMedia);

export default router;
