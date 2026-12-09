# 11 — Environment and Configuration

> **Security Rule:** Never commit real `.env` files, API keys, service-role keys, or Telegram session strings to Git.

## 1. Frontend Environment Variables (Browser-Safe)
Template: `frontend/.env.example` (and local `frontend/.env` configured for Phase 3)
```env
VITE_API_BASE_URL=http://localhost:5000
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

## 2. Backend Environment Variables (Strictly Private)
Template: `backend/.env.example`
```env
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:5173

# Future Supabase configuration (Phase 3+)
# SUPABASE_URL=
# SUPABASE_SERVICE_ROLE_KEY=

# Future Telegram MTProto configuration (Phase 4+)
# TELEGRAM_API_ID=
# TELEGRAM_API_HASH=
# TELEGRAM_BOT_TOKEN=
# TELEGRAM_SESSION=
# TELEGRAM_CHANNEL_ID=
```

## 3. Development & Production Notes
- **Development:** Frontend runs on Vite (`http://localhost:5173`), Backend runs on Express (`http://localhost:5000`).
- **Production (Render):** Configure all secrets in the Render Dashboard Environment tab for both the Web Service and the Cron Job service.
