# 20 — Backend Error Handling and Logging

- **`AppError` (`backend/src/utils/AppError.js`):** Operational error class with `statusCode`, `code`, and `isOperational`.
- **`notFound` (`backend/src/middleware/notFound.js`):** Returns `404` JSON `{ success: false, error: { code: 'ROUTE_NOT_FOUND', message } }`.
- **`errorHandler` (`backend/src/middleware/errorHandler.js`):** Logs structured error with `requestId` and returns sanitized JSON (hiding internal messages in production).
- **`requestId` (`backend/src/middleware/requestId.js`):** Generates a UUID per request and sets `X-Request-Id`.
- **`logger` (`backend/src/config/logger.js`):** JSON structured logs (`error`, `warn`, `info`, `debug` disabled in production); never logs `Authorization` headers or `.env` secrets.
