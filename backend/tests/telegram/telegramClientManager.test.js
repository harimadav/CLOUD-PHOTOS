import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTelegramClient,
  getTelegramClient,
  isTelegramClientReady,
  disconnectTelegramClient,
  normalizeTelegramChannelId,
  recordFloodWait,
  getRemainingFloodWaitSeconds,
  _resetTelegramClientManagerForTest,
} from '../../src/integrations/telegram/telegramClientManager.js';

test('normalizeTelegramChannelId prepends -100 only to bare positive numeric IDs', () => {
  assert.equal(normalizeTelegramChannelId('5906319314'), '-1005906319314');
  assert.equal(normalizeTelegramChannelId('-1005906319314'), '-1005906319314');
  assert.equal(normalizeTelegramChannelId('@mychannel'), '@mychannel');
});

test('initializeTelegramClient initializes once and reuses the same client', async () => {
  _resetTelegramClientManagerForTest();
  let calls = 0;
  const fakeClient = { disconnect: async () => {} };
  const factory = async () => {
    calls += 1;
    return fakeClient;
  };

  const c1 = await initializeTelegramClient({ createTelegramClient: factory });
  const c2 = await getTelegramClient({ createTelegramClient: factory });

  assert.equal(calls, 1);
  assert.equal(c1, fakeClient);
  assert.equal(c2, fakeClient);
  assert.equal(isTelegramClientReady(), true);

  await disconnectTelegramClient();
  assert.equal(isTelegramClientReady(), false);
});

test('initializeTelegramClient deduplicates concurrent initialization calls', async () => {
  _resetTelegramClientManagerForTest();
  let calls = 0;
  const fakeClient = { disconnect: async () => {} };
  const factory = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return fakeClient;
  };

  const [c1, c2, c3] = await Promise.all([
    initializeTelegramClient({ createTelegramClient: factory }),
    initializeTelegramClient({ createTelegramClient: factory }),
    getTelegramClient({ createTelegramClient: factory }),
  ]);

  assert.equal(calls, 1);
  assert.equal(c1, fakeClient);
  assert.equal(c2, fakeClient);
  assert.equal(c3, fakeClient);
  await disconnectTelegramClient();
});

test('initializeTelegramClient blocks during active FLOOD_WAIT', async () => {
  _resetTelegramClientManagerForTest();
  recordFloodWait(120);
  assert.ok(getRemainingFloodWaitSeconds() > 0);

  let called = false;
  await assert.rejects(
    () =>
      initializeTelegramClient({
        createTelegramClient: async () => {
          called = true;
          return {};
        },
      }),
    (err) => err.code === 'TELEGRAM_FLOOD_WAIT' && err.retryAfterSeconds > 0
  );
  assert.equal(called, false);
  _resetTelegramClientManagerForTest();
});
