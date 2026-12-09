-- Migration 4: Restrict Sensitive Column Privileges for Authenticated Role
-- Fixes:
-- 1. profiles: authenticated users can only UPDATE display_name and avatar_url (not id, email, created_at).
-- 2. media: authenticated users can only SELECT and UPDATE is_favorite (not user_id, telegram_*, status, file_size, etc.).
--    All media INSERT, DELETE, and trusted status/Telegram updates are mediated by the backend service_role.

REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (display_name, avatar_url) ON public.profiles TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.media FROM authenticated;
GRANT UPDATE (is_favorite) ON public.media TO authenticated;
