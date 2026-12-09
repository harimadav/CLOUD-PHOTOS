import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  getPreferences,
  updatePreferences,
  startScan,
  getScanStatus,
  listPeople,
  getPersonMedia,
  renamePerson,
  mergePeople,
  splitPerson,
  removePersonFace,
  changePersonRepresentative,
  deletePerson,
  getPersonAvatar,
  consolidatePeople,
} from '../controllers/peopleController.js';

const router = Router();

router.get('/preferences', authenticate, getPreferences);
router.patch('/preferences', authenticate, updatePreferences);
router.post('/scan', authenticate, startScan);
router.get('/scan/status', authenticate, getScanStatus);
router.post('/merge', authenticate, mergePeople);
router.post('/consolidate', authenticate, consolidatePeople);
router.get('/', authenticate, listPeople);
router.get('/:personId/avatar', authenticate, getPersonAvatar);
router.get('/:personId/media', authenticate, getPersonMedia);
router.patch('/:personId', authenticate, renamePerson);
router.post('/:personId/split', authenticate, splitPerson);
router.delete('/:personId/faces/:faceId', authenticate, removePersonFace);
router.patch('/:personId/representative', authenticate, changePersonRepresentative);
router.delete('/:personId', authenticate, deletePerson);

export default router;
