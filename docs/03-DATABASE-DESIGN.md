# 03 — Database Design

## 1. Database Overview

Supabase PostgreSQL stores all application metadata, user ownership mappings, album relationships, upload job states, and Trash lifecycle timestamps. **No binary photo or video files are stored in PostgreSQL**; binaries reside in the private Telegram channel and are referenced by `telegram_channel_id`, `telegram_message_id`, and `telegram_file_id`.

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    PROFILES ||--o{ MEDIA : owns
    PROFILES ||--o{ ALBUMS : owns
    PROFILES ||--o{ UPLOAD_JOBS : initiates
    ALBUMS ||--o{ ALBUM_MEDIA : contains
    MEDIA ||--o{ ALBUM_MEDIA : belongs_to

    PROFILES {
        uuid id PK
        text email
        text display_name
        timestamptz created_at
        timestamptz updated_at
    }
    MEDIA {
        uuid id PK
        uuid user_id FK
        text original_filename
        text mime_type
        text media_type
        bigint file_size
        text telegram_channel_id
        bigint telegram_message_id
        text telegram_file_id
        boolean is_favorite
        boolean is_trashed
        timestamptz trashed_at
        timestamptz delete_after
        timestamptz created_at
        timestamptz updated_at
    }
    ALBUMS {
        uuid id PK
        uuid user_id FK
        text name
        timestamptz created_at
        timestamptz updated_at
    }
    ALBUM_MEDIA {
        uuid album_id PK,FK
        uuid media_id PK,FK
        timestamptz added_at
    }
    UPLOAD_JOBS {
        uuid id PK
        uuid user_id FK
        text idempotency_key
        text original_filename
        bigint file_size
        text status
        text error_message
        uuid media_id FK
        timestamptz created_at
        timestamptz updated_at
    }
```

## 3. Table Definitions

### 3.1 `profiles`
- **Purpose:** Stores application-level user profile data linked 1:1 to `auth.users`.
- **Columns:** `id` (uuid, PK, references `auth.users(id)` ON DELETE CASCADE), `email` (text, not null), `display_name` (text), `created_at` (timestamptz), `updated_at` (timestamptz).

### 3.2 `media`
- **Purpose:** Stores metadata and Telegram references for every uploaded photo and video.
- **Columns:**
  - `id` (uuid, PK, default `gen_random_uuid()`)
  - `user_id` (uuid, FK -> `profiles(id)` ON DELETE CASCADE, not null)
  - `original_filename` (text, not null)
  - `mime_type` (text, not null)
  - `media_type` (text, check `media_type IN ('photo', 'video')`, not null)
  - `file_size` (bigint, not null, check `file_size > 0`)
  - `telegram_channel_id` (text, not null)
  - `telegram_message_id` (bigint, not null)
  - `telegram_file_id` (text, nullable)
  - `is_favorite` (boolean, default `false`, not null)
  - `is_trashed` (boolean, default `false`, not null)
  - `trashed_at` (timestamptz, nullable)
  - `delete_after` (timestamptz, nullable)
  - `created_at` (timestamptz, default `now()`, not null)
  - `updated_at` (timestamptz, default `now()`, not null)

### 3.3 `albums`
- **Purpose:** Stores user-created albums.
- **Columns:** `id` (uuid, PK), `user_id` (uuid, FK -> `profiles(id)` ON DELETE CASCADE), `name` (text, not null), `created_at` (timestamptz), `updated_at` (timestamptz).

### 3.4 `album_media`
- **Purpose:** Many-to-many join table between `albums` and `media`.
- **Columns:** `album_id` (uuid, FK -> `albums(id)` ON DELETE CASCADE), `media_id` (uuid, FK -> `media(id)` ON DELETE CASCADE), `added_at` (timestamptz).
- **Primary Key:** Composite `(album_id, media_id)`.

### 3.5 `upload_jobs`
- **Purpose:** Tracks upload lifecycle, prevents duplicate uploads via `idempotency_key`, and supports failure reconciliation.
- **Columns:** `id` (uuid, PK), `user_id` (uuid, FK -> `profiles(id)` ON DELETE CASCADE), `idempotency_key` (text, unique per user), `original_filename` (text), `file_size` (bigint), `status` (text: `pending`, `uploading`, `completed`, `failed`), `error_message` (text), `media_id` (uuid, FK -> `media(id)` ON DELETE SET NULL), `created_at` (timestamptz), `updated_at` (timestamptz).

## 4. Indexing Strategy

- `idx_media_user_active`: `(user_id, is_trashed, created_at DESC)` for fast gallery loading.
- `idx_media_user_favorite`: `(user_id, is_favorite, is_trashed)` for Favorites view.
- `idx_media_trash_cleanup`: `(is_trashed, delete_after)` for the 48-hour scheduled cleanup job.
- `idx_media_filename_search`: `(user_id, original_filename)` (or `pg_trgm` GIN index) for filename search.
- `idx_albums_user`: `(user_id, created_at DESC)`.

## 5. Row Level Security (RLS) Strategy

- RLS is **enabled on all tables**.
- Policies enforce `auth.uid() = user_id` (and `auth.uid() = id` on `profiles`) for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- **Column-Level Privileges (Migration 4):** `authenticated` users can only `UPDATE (display_name, avatar_url)` on `profiles` and `UPDATE (is_favorite)` on `media`. `INSERT`, `DELETE`, and trusted status/Telegram-reference updates on `media` and `upload_jobs` are restricted to the backend `service_role`.
- The backend uses the Supabase Service Role Key for administrative operations (e.g., cron cleanup) while still explicitly filtering by `user_id` on all user-initiated requests.

## 6. Trash & Upload Job Lifecycles

- **Trash:** Moving to Trash sets `is_trashed = true`, `trashed_at = now()`, `delete_after = now() + interval '48 hours'`. Restoring sets `is_trashed = false`, `trashed_at = null`, `delete_after = null`.
- **Upload Jobs:** Created as `pending` -> `uploading` during Telegram transfer -> `completed` once `media` row is inserted, or `failed` with `error_message` on error.
