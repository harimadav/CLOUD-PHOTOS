import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createTelegramClient, getTelegramConfig } from '../telegramClient.js';

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function main() {
  console.log('=== Telegram MTProto PoC (Phase 4) ===\n');
  const { channelId } = getTelegramConfig();
  const client = await createTelegramClient();

  try {
    // TEST 1: Connection & Identity
    const me = await client.getMe();
    console.log(`[PASS] TEST 1 — Connected as bot: @${me.username || me.id}`);

    // TEST 2: Private-channel access
    const entity = await client.getEntity(channelId);
    console.log(`[PASS] TEST 2 — Private channel resolved: "${entity.title || 'Channel'}"`);

    // Create harmless temporary test file
    const tmpDir = path.resolve('tmp-poc');
    await fs.mkdir(tmpDir, { recursive: true });
    const testFilePath = path.join(tmpDir, 'poc-test-image.bin');
    const originalBytes = crypto.randomBytes(4096);
    const originalHash = sha256(originalBytes);
    await fs.writeFile(testFilePath, originalBytes);

    // TEST 3: Original file upload (forceDocument: true)
    const sentMsg = await client.sendFile(entity, {
      file: testFilePath,
      forceDocument: true,
      caption: 'Phase 4 PoC integrity test (safe to delete)',
    });
    console.log(`[PASS] TEST 3 — Uploaded as document. Message ID: ${sentMsg.id}, Size: ${originalBytes.length} bytes`);

    // TEST 4: Original file download & SHA-256 verification
    const downloadedBuffer = await client.downloadMedia(sentMsg);
    const downloadedHash = sha256(downloadedBuffer);
    const hashMatch = originalHash === downloadedHash && downloadedBuffer.length === originalBytes.length;
    console.log(
      `[${hashMatch ? 'PASS' : 'FAIL'}] TEST 4 — Download & SHA-256 match: ${hashMatch} (${downloadedBuffer.length} bytes)`
    );

    // TEST 5: Message deletion
    await client.deleteMessages(entity, [sentMsg.id], { revoke: true });
    const afterDelete = await client.getMessages(entity, { ids: [sentMsg.id] });
    const isDeleted = !afterDelete?.[0];
    console.log(`[${isDeleted ? 'PASS' : 'FAIL'}] TEST 5 — Message deletion verified: ${isDeleted}`);

    // Cleanup local temp file
    await fs.rm(tmpDir, { recursive: true, force: true });
  } finally {
    await client.disconnect();
  }
}

main().catch((err) => {
  console.error('[FAIL] PoC Error:', err.message);
  process.exit(1);
});
