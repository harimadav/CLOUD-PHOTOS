import { createTelegramClient } from './telegramClient.js';
import { logger } from '../../config/logger.js';

let sharedClient = null;
let initPromise = null;
let isReady = false;
let floodWaitUntilMs = 0;

/**
 * Normalizes a Telegram channel ID so bare positive numeric IDs get the `-100` prefix.
 */
export function normalizeTelegramChannelId(channelId) {
  if (channelId === null || channelId === undefined) return channelId;
  const str = String(channelId).trim();
  if (/^\d+$/.test(str)) {
    return `-100${str}`;
  }
  return str;
}

/**
 * Records an active Telegram FLOOD_WAIT cooldown window.
 */
export function recordFloodWait(seconds) {
  const waitSec = Number(seconds);
  if (Number.isFinite(waitSec) && waitSec > 0) {
    const until = Date.now() + waitSec * 1000;
    if (until > floodWaitUntilMs) {
      floodWaitUntilMs = until;
    }
  }
}

/**
 * Returns remaining FLOOD_WAIT seconds if active, or 0 if clear.
 */
export function getRemainingFloodWaitSeconds() {
  const remainingMs = floodWaitUntilMs - Date.now();
  if (remainingMs <= 0) {
    floodWaitUntilMs = 0;
    return 0;
  }
  return Math.ceil(remainingMs / 1000);
}

/**
 * Clears FLOOD_WAIT state (primarily for testing).
 */
export function clearFloodWait() {
  floodWaitUntilMs = 0;
}

/**
 * Initializes the shared Telegram client once. Concurrent calls share the same Promise.
 */
export async function initializeTelegramClient(deps = {}) {
  if (isReady && sharedClient) {
    return sharedClient;
  }
  if (initPromise) {
    return initPromise;
  }

  const remainingFlood = getRemainingFloodWaitSeconds();
  if (remainingFlood > 0) {
    const err = new Error(`Telegram rate limit: wait ${remainingFlood}s`);
    err.code = 'TELEGRAM_FLOOD_WAIT';
    err.retryAfterSeconds = remainingFlood;
    throw err;
  }

  const factory = deps.createTelegramClient || createTelegramClient;

  initPromise = (async () => {
    try {
      const client = await factory();
      sharedClient = client;
      isReady = true;
      logger.info('Shared Telegram client initialized');
      return sharedClient;
    } catch (err) {
      sharedClient = null;
      isReady = false;
      const msg = String(err?.message || '');
      const floodMatch = msg.match(/FLOOD_WAIT_(\d+)/i) || (err?.seconds ? [null, err.seconds] : null);
      if (floodMatch) {
        recordFloodWait(Number(floodMatch[1]));
      }
      logger.error('Failed to initialize shared Telegram client', {
        message: err?.message || 'Unknown error',
      });
      throw err;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

/**
 * Returns the ready shared Telegram client, initializing it if needed.
 */
export async function getTelegramClient(deps = {}) {
  if (isReady && sharedClient) {
    return sharedClient;
  }
  return initializeTelegramClient(deps);
}

/**
 * Returns true if the shared Telegram client is initialized and ready.
 */
export function isTelegramClientReady() {
  return Boolean(isReady && sharedClient);
}

/**
 * Gracefully disconnects the shared Telegram client.
 */
export async function disconnectTelegramClient() {
  const client = sharedClient;
  sharedClient = null;
  isReady = false;
  initPromise = null;
  if (client && typeof client.disconnect === 'function') {
    await client.disconnect().catch(() => {});
  }
}

/**
 * Resets internal manager state (for unit tests).
 */
export function _resetTelegramClientManagerForTest() {
  sharedClient = null;
  initPromise = null;
  isReady = false;
  floodWaitUntilMs = 0;
}
