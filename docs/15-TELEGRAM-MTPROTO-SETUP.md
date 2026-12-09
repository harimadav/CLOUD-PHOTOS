# 15 — Telegram MTProto Setup

## 1. Required Backend Environment Variables
Configure these in `backend/.env` (never in `frontend/.env` and never committed to Git):
- `TELEGRAM_API_ID` — From [my.telegram.org](https://my.telegram.org)
- `TELEGRAM_API_HASH` — From [my.telegram.org](https://my.telegram.org)
- `TELEGRAM_BOT_TOKEN` — From `@BotFather`
- `TELEGRAM_CHANNEL_ID` — Private channel ID (e.g., `-100xxxxxxxxxx`)
- `TELEGRAM_SESSION` — Optional `StringSession` for reusing bot sessions

## 2. Private Channel Configuration
1. Create a **Private Channel** (`Telegram Photos Cloud Storage`).
2. Add the bot as an **Administrator** with **Post Messages** and **Delete Messages** permissions.

## 3. Running the PoC
```powershell
cd "C:\INTERNSHIP PROJECTS\TELEGRAM PHOTOS CLOUD\backend"
node src/integrations/telegram/poc/runPoc.js
```
