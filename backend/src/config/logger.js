import { env } from './env.js';

function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta,
  };
  return JSON.stringify(entry);
}

export const logger = {
  error(message, meta) {
    console.error(formatLog('error', message, meta));
  },
  warn(message, meta) {
    console.warn(formatLog('warn', message, meta));
  },
  info(message, meta) {
    console.info(formatLog('info', message, meta));
  },
  debug(message, meta) {
    if (!env.isProduction) {
      console.debug(formatLog('debug', message, meta));
    }
  },
};
