# 16 — Telegram MTProto PoC Results

- **Library:** `teleproto` v1.234.0 (Node.js `v26.13.0`, ES Modules)
- **Authentication Model:** Bot authentication via MTProto (`botAuthToken`)
- **Channel:** Private channel `"Telegram Photos Cloud Storage"`

| Test | Result | Evidence |
|---|---|---|
| TEST 1: MTProto Connection & Auth | PASS | Signed in as `@PhotosCloudStorageBot` on DC 5 (layer 234) |
| TEST 2: Private-Channel Access | PASS | Resolved `"Telegram Photos Cloud Storage"` |
| TEST 3: Original File Upload | PASS | Uploaded 4096-byte test file with `forceDocument: true` (Message ID: 3) |
| TEST 4: Download & SHA-256 Integrity | PASS | Downloaded 4096 bytes; `Original SHA-256 == Downloaded SHA-256` (`true`) |
| TEST 5: Message Deletion | PASS | `deleteMessages(..., { revoke: true })` succeeded; `getMessages` confirmed deleted (`true`) |
| TEST 6: File-Size Behavior | NOT VERIFIED | 4096-byte PoC file tested; large-file (>50 MB) streaming deferred to Phase 7/8 |
| TEST 7: Error Handling | PASS | `getTelegramConfig()` throws explicit error when env vars are missing; no secrets logged |
