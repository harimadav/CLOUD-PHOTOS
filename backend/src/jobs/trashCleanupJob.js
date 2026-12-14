import { pathToFileURL } from 'node:url';
import { supabaseAdmin } from '../config/supabase.js';
import { logger } from '../config/logger.js';
import { permanentlyDeleteUserMedia } from '../services/mediaMetadataService.js';
import { disconnectTelegramClient } from '../integrations/telegram/telegramClientManager.js';

const DEFAULT_BATCH_SIZE = Number(process.env.TRASH_CLEANUP_BATCH_SIZE) || 25;
const DEFAULT_CONCURRENCY = Math.min(3, Math.max(1, Number(process.env.TRASH_CLEANUP_CONCURRENCY) || 2));
const DEFAULT_INTERVAL_MS = Math.max(60_000, Number(process.env.TRASH_CLEANUP_INTERVAL_MS) || 15 * 60 * 1000);

let cleanupTimer = null;
let cleanupInProgress = false;

export async function runTrashCleanup(
  {
    batchSize = DEFAULT_BATCH_SIZE,
    concurrency = DEFAULT_CONCURRENCY,
    now = new Date(),
  } = {},
  db = supabaseAdmin,
  deps = {}
) {
  const startedAt = Date.now();
  const nowIso = now.toISOString();
  const deleteMedia = deps.permanentlyDeleteUserMedia || permanentlyDeleteUserMedia;

  const { data: expiredRows, error: expiredErr } = await db
    .from('media')
    .select('id, user_id, status')
    .eq('status', 'trashed')
    .not('purge_at', 'is', null)
    .lte('purge_at', nowIso)
    .order('purge_at', { ascending: true })
    .limit(batchSize);

  if (expiredErr) {
    throw new Error(`Failed to query expired trashed media: ${expiredErr.message || 'DB_ERROR'}`);
  }

  const queue = [...(expiredRows || [])];
  const summary = {
    discovered: queue.length,
    expiredCount: (expiredRows || []).length,
    staleCount: 0,
    deleted: 0,
    staleRecovered: 0,
    failed: 0,
    floodWaitHit: false,
    retryAfterSeconds: null,
    durationMs: 0,
  };

  if (queue.length === 0) {
    summary.durationMs = Date.now() - startedAt;
    logger.info('Trash cleanup completed (no eligible records)', summary);
    return summary;
  }

  const workerCount = Math.min(concurrency, queue.length);

  async function worker() {
    while (queue.length > 0 && !summary.floodWaitHit) {
      const item = queue.shift();
      if (!item) break;

      try {
        await deleteMedia({ userId: item.user_id, mediaId: item.id }, db, deps);
        summary.deleted += 1;
        if (item.status === 'deleting') {
          summary.staleRecovered += 1;
        }
      } catch (err) {
        if (err?.code === 'TELEGRAM_FLOOD_WAIT') {
          summary.floodWaitHit = true;
          summary.retryAfterSeconds = err?.retryAfterSeconds || null;
          summary.failed += 1;
          break;
        }
        summary.failed += 1;
        logger.warn('Trash cleanup item failed', {
          mediaId: item.id,
          code: err?.code || 'UNKNOWN',
        });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  summary.durationMs = Date.now() - startedAt;
  logger.info('Trash cleanup completed', summary);
  return summary;
}

export function startTrashCleanupScheduler({ intervalMs = DEFAULT_INTERVAL_MS } = {}) {
  if (cleanupTimer) return;

  const runSafely = async () => {
    if (cleanupInProgress) return;
    cleanupInProgress = true;
    try {
      await runTrashCleanup();
    } catch (err) {
      logger.error('Scheduled trash cleanup failed', { message: err?.message || 'Unknown error' });
    } finally {
      cleanupInProgress = false;
    }
  };

  // Run once shortly after startup, then on the configured interval
  const initialDelay = setTimeout(() => {
    void runSafely();
  }, 5000);
  if (typeof initialDelay.unref === 'function') initialDelay.unref();

  cleanupTimer = setInterval(() => {
    void runSafely();
  }, intervalMs);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  logger.info('Trash cleanup scheduler started', { intervalMs });
}

export function stopTrashCleanupScheduler() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
    logger.info('Trash cleanup scheduler stopped');
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(
      'Usage: node src/jobs/trashCleanupJob.js [--help]\n' +
        'Deletes expired trashed media (purge_at <= now) and recovers stale deleting records.'
    );
    process.exit(0);
  }

  import('dotenv/config')
    .then(() => runTrashCleanup())
    .then(async () => {
      await disconnectTelegramClient();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Trash cleanup job failed', { message: err?.message || 'Unknown error' });
      await disconnectTelegramClient();
      process.exit(1);
    });
}
