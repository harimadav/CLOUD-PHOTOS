import { Router } from 'express';
import { env } from '../config/env.js';

const router = Router();

router.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'Telegram Photos Cloud API is running',
    service: 'telegram-photos-cloud-backend',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
  });
});

export default router;
