# 05 — Application Workflows

This document defines the end-to-end workflows for all MVP features.

## 1. Registration, Login & Logout
- **Registration:** User submits email/password -> Frontend calls `supabase.auth.signUp()` -> Supabase creates `auth.users` record and triggers `profiles` row creation -> User is redirected to Gallery.
- **Login:** User submits credentials -> Frontend calls `supabase.auth.signInWithPassword()` -> Supabase returns JWT -> Frontend stores session and attaches `Bearer <jwt>` to all `/api/*` requests.
- **Logout:** User clicks Logout -> Frontend calls `supabase.auth.signOut()` -> Session cleared, user redirected to Login.

## 2. Photo & Video Upload

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend
    participant BE as Backend
    participant DB as Supabase DB
    participant TG as Telegram Channel

    U->>FE: Select photo/video
    FE->>BE: POST /api/media/upload (JWT + File)
    BE->>DB: Insert upload_jobs (status: pending)
    BE->>TG: Upload file via MTProto
    TG-->>BE: Return message_id & file_id
    BE->>DB: Insert media record & update upload_jobs (completed)
    BE-->>FE: 201 Created (media metadata)
```

## 3. Gallery Loading, Preview, Playback & Download
- **Gallery Loading:** Frontend calls `GET /api/media?page=1&limit=50` -> Groups returned items by `created_at` date.
- **Preview / Playback:** Clicking an item opens a modal requesting `GET /api/media/:id/content` -> Backend verifies ownership and streams bytes from Telegram.
- **Download:** Clicking Download requests `GET /api/media/:id/download` -> Backend sets `Content-Disposition: attachment; filename="<original_filename>"` and streams the original file.

## 4. Favorites, Albums & Filename Search
- **Favorites:** `PATCH /api/media/:id/favorite` updates `is_favorite`. Dedicated Favorites view queries `GET /api/media?favorite=true`.
- **Albums:** Users create/rename/delete albums via `/api/albums` and manage membership via `/api/albums/:id/media`.
- **Search:** Search bar debounces input and calls `GET /api/media?search=<query>`.

## 5. Trash, Restore & 48-Hour Automatic Deletion
- **Move to Trash / Bulk Trash:** `PATCH /api/media/:id/trash` or `POST /api/media/bulk-trash` sets `is_trashed = true`, `trashed_at = now()`, `delete_after = now() + 48h`.
- **Restore:** `POST /api/media/:id/restore` clears `is_trashed`, `trashed_at`, and `delete_after`.
- **Scheduled Permanent Deletion:** Render Cron Job queries `media WHERE is_trashed = true AND delete_after <= now()` -> Deletes Telegram message via `channels.deleteMessages` -> On success, deletes `media` row in Supabase. If Telegram deletion fails, logs error and retries on next cron run.

## 6. Storage Dashboard Calculation
- Frontend requests `GET /api/storage/summary` -> Backend aggregates `COUNT(*)` and `SUM(file_size)` grouped by `media_type` for `req.user.id`.
