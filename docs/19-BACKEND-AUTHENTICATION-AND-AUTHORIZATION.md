# 19 — Backend Authentication and Authorization

## 1. JWT Verification (`backend/src/middleware/authenticate.js`)
- Extracts `Authorization: Bearer <token>`.
- Verifies the token server-side via `supabaseAdmin.auth.getUser(token)`.
- Attaches `req.user = { id: data.user.id, email: data.user.email }`.
- Missing, malformed, or invalid/expired tokens return `401 Unauthorized`.

## 2. Authorization Foundation (`backend/src/services/ownershipService.js`)
- `assertRecordOwnership(table, recordId, userId)` validates `table` against an explicit allowlist (`media`, `albums`, `upload_jobs`), validates UUID format, and verifies ownership (`404` if missing, `403` if owned by another user).

## 3. Live Two-User JWT Verification (`backend/tests/auth/liveAuthVerification.js`)
- **TEST C (User A):** `200 OK` returning verified User A UUID.
- **TEST D (User B):** `200 OK` returning verified User B UUID.
- **TEST E (Spoofing Prevention):** Passing `?user_id=<User B>` with User A's token still returned User A's UUID.
