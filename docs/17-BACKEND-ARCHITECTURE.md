# 17 — Backend Architecture

## 1. Folder Structure (`backend/src/`)
- `config/`: `env.js` (centralized env validation), `supabase.js` (admin & auth-verification clients), `logger.js` (structured logging with secret redaction).
- `middleware/`: `requestId.js`, `authenticate.js` (Supabase JWT verification), `notFound.js`, `errorHandler.js`.
- `routes/`: `healthRoutes.js`, `testRoutes.js`.
- `services/`: `authService.js`, `ownershipService.js`.
- `integrations/telegram/`: Preserved MTProto client (`telegramClient.js`, `poc/`).
- `utils/`: `AppError.js`, `apiResponse.js`.
- `app.js` & `server.js`: Express app setup and HTTP server lifecycle.

## 2. Middleware Sequence
1. `requestId` (`X-Request-Id`)
2. Request logger (redacting `Authorization` headers)
3. `cors({ origin: env.FRONTEND_URL, credentials: true })`
4. `express.json()`
5. Routes (`/api/health`, `/api/test/protected`)
6. `notFound` (404 JSON)
7. `errorHandler` (centralized JSON error response)
