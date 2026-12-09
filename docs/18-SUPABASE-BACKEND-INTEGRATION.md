# 18 — Supabase Backend Integration

- **Module:** `backend/src/config/supabase.js`
- **Client:** `supabaseAdmin` initialized with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- **Session Options:** `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`.
- **Security Rule:** `supabaseAdmin` bypasses PostgreSQL RLS. Every future backend query on user data must explicitly filter by `req.user.id` or call `assertRecordOwnership()`.
