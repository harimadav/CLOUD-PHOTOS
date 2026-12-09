import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { sendSuccess } from '../utils/apiResponse.js';

const router = Router();

router.get('/protected', authenticate, (req, res) => {
  return sendSuccess(res, {
    authenticated: true,
    user: {
      id: req.user.id,
    },
  });
});

export default router;
