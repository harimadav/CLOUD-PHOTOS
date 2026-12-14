import { env } from './src/config/env.js';
import { logger } from './src/config/logger.js';
import app from './src/app.js';
import {
  initializeTelegramClient,
  disconnectTelegramClient,
} from './src/integrations/telegram/telegramClientManager.js';
import {
  startFaceProcessingWorker,
  stopFaceProcessingWorker,
} from './src/jobs/faceProcessingWorker.js';
import {
  startTrashCleanupScheduler,
  stopTrashCleanupScheduler,
} from './src/jobs/trashCleanupJob.js';

const server = app.listen(env.port, '0.0.0.0', () => {
  logger.info(`Telegram Photos Cloud backend listening on http://0.0.0.0:${env.port}`);
  initializeTelegramClient().catch((err) => {
    logger.warn('Telegram client startup initialization deferred', {
      message: err?.message || 'Unknown error',
    });
  });
  if (process.env.DISABLE_IN_PROCESS_FACE_WORKER !== 'true') {
    startFaceProcessingWorker();
  }
  if (process.env.DISABLE_IN_PROCESS_TRASH_CLEANUP !== 'true') {
    startTrashCleanupScheduler();
  }
});

async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully`);
  stopFaceProcessingWorker();
  stopTrashCleanupScheduler();
  await disconnectTelegramClient();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
