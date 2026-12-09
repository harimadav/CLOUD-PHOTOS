import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || 500;
  const code = err.code || 'INTERNAL_SERVER_ERROR';
  const message =
    err.isOperational || !env.isProduction ? err.message : 'An unexpected error occurred';

  logger.error('Request error', {
    requestId: req.requestId,
    statusCode,
    code,
    path: req.originalUrl,
  });

  res.status(statusCode).json({
    success: false,
    requestId: req.requestId,
    error: {
      code,
      message,
    },
  });
}
