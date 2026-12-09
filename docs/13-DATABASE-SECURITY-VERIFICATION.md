# 13 — Database Security Verification

## 1. Purpose
This document records the Phase 3 security audit of the 5 PostgreSQL tables (`profiles`, `media`, `albums`, `album_media`, `upload_jobs`), Row Level Security (RLS) policies, sensitive column privileges, and frontend Supabase configuration.

## 2. Tables, RLS & Column Privileges Audited

| Table | RLS Enabled | Policies | Column-Level Restrictions |
|---|---|---|---|
| `profiles` | Yes | `profiles_select_own`, `profiles_update_own` (`auth.uid() = id`) | `UPDATE` restricted to `(display_name, avatar_url)` via Migration 4 |
| `media` | Yes | `media_select_own`, `media_insert_own`, `media_update_own`, `media_delete_own` (`auth.uid() = user_id`) | `INSERT`, `DELETE` revoked from `authenticated`; `UPDATE` restricted to `(is_favorite)` via Migration 4 |
| `albums` | Yes | `albums_select_own`, `albums_insert_own`, `albums_update_own`, `albums_delete_own` (`auth.uid() = user_id`) | Full owner CRUD |
| `album_media` | Yes | `album_media_select_own`, `album_media_insert_own` (checks both `albums.user_id` and `media.user_id`), `album_media_delete_own` | Owner-only association |
| `upload_jobs` | Yes | `upload_jobs_select_own` (`auth.uid() = user_id`) | `SELECT` only for `authenticated`; mutations backend-only |

## 3. Corrective Migration
- `supabase/migrations/20261202000400_column_privileges.sql`: Revoked unrestricted `UPDATE` on `profiles` (granting only `display_name, avatar_url`) and revoked `INSERT, UPDATE, DELETE` on `media` (granting only `UPDATE (is_favorite)`).

## 4. Test Matrix

| Test ID | Test Description | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| SEC-01 | Unauthenticated `SELECT` on all 5 tables | Blocked / `0` rows | `0` rows returned for all 5 tables | PASS |
| SEC-02 | Invalid login credentials rejected | Auth error returned | `Invalid login credentials` | PASS |
| SEC-03 | Frontend `.env` excluded from Git | `.env` in `.gitignore` | Verified in `.gitignore` | PASS |
| SEC-04 | Frontend lint & production build | 0 errors | `eslint .` & `vite build` passed | PASS |
| SEC-05 | Live User A / User B cross-user isolation (T1–T9) | Cross-user & sensitive writes denied | T1–T9 all passed (`42501` on sensitive/upload_job writes, RLS violation on cross-user `album_media`, `0` rows on cross-user reads) | PASS |
