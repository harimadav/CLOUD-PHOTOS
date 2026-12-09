# 14 — Telegram MTProto Library Evaluation

## 1. Library Selection: `teleproto`
- **Package:** `teleproto` ([npm](https://www.npmjs.com/package/teleproto) | [GitHub](https://github.com/sanyok12345/teleproto))
- **License:** MIT
- **Maintenance Status:** Actively maintained direct fork of GramJS (`telegram`, which is officially archived and unmaintained).
- **Compatibility:** Supports Node.js 18+ (project uses `v26.13.0`) and JavaScript ES Modules (`import { TelegramClient } from "teleproto"`).
- **Session Persistence:** Supports `StringSession` for headless server restarts.

## 2. Authentication Model Comparison

| Criterion | Option A: Bot Auth (`botAuthToken`) | Option B: User-Account Auth |
|---|---|---|
| Setup | `api_id`, `api_hash`, `bot_token` (`@BotFather`) | `api_id`, `api_hash`, phone number, SMS/2FA |
| Least Privilege | Yes — scoped only to channels where added as admin | No — full access to a personal/dedicated account |
| Headless Deployment | Ideal — no interactive phone/OTP needed | Requires pre-generated `StringSession` |
| File Size Limit (MTProto) | Up to 2 GB (free) | Up to 2 GB (free) / 4 GB (Premium) |
| `channels.deleteMessages` | Supported for bots with admin delete permission *(to be verified in PoC)* | Supported *(to be verified in PoC)* |

**Recommendation:** Start with **Option A (Bot Authentication via MTProto)** as the least-privileged, safest model. If the PoC reveals any bot limitation (e.g., deleting older messages), we will document the exact failure before considering Option B.

## 3. Unverified Assumptions (To Be Tested in Stage 4.7)
- `forceDocument: true` in `client.sendFile()` preserves original bytes (SHA-256 match) without Telegram photo compression.
- `client.deleteMessages()` / `channels.deleteMessages` succeeds for bot-uploaded messages in the private channel.
