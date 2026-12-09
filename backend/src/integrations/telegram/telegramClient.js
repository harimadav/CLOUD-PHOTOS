import { TelegramClient } from 'teleproto';
import { StringSession } from 'teleproto/sessions/index.js';

export function getTelegramConfig() {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH;
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const channelId = process.env.TELEGRAM_CHANNEL_ID;
  const sessionString = process.env.TELEGRAM_SESSION || '';

  if (!apiId || !apiHash || !botToken || !channelId) {
    throw new Error('Missing required Telegram environment variables in backend/.env');
  }

  return { apiId, apiHash, botToken, channelId, sessionString };
}

export async function createTelegramClient() {
  const { apiId, apiHash, botToken, sessionString } = getTelegramConfig();
  const client = new TelegramClient(new StringSession(sessionString), apiId, apiHash, {
    connectionRetries: 5,
  });

  await client.start({
    botAuthToken: botToken,
  });

  return client;
}
