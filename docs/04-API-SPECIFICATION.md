# 04 — API Specification

## 1. API Conventions

- **Base URL:** `/api`
- **Authentication:** All endpoints require `Authorization: Bearer <supabase_jwt>` unless noted otherwise.
- **Authorization:** Every resource operation verifies `resource.user_id === req.user.id`.
- **Pagination:** List endpoints accept `?page=1&limit=50` and return `{ data, pagination: { page, limit, total, totalPages } }`.
- **Error Format:** `{ error: { code: string, message: string, details?: any } }`.

## 2. Media Endpoints

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/media/upload` | Upload photo/video (`multipart/form-data`, optional `X-Idempotency-Key`) |
| `GET` | `/api/media` | List active (non-trashed) media, supports `?search=`, `?favorite=true`, `?page=`, `?limit=` |
| `GET` | `/api/media/:id` | Get single media metadata |
| `GET` | `/api/media/:id/content` | Stream media content for inline preview/playback |
| `GET` | `/api/media/:id/download` | Stream original file with `Content-Disposition: attachment` |
| `PATCH` | `/api/media/:id/favorite` | Toggle or set `is_favorite` (`{ is_favorite: boolean }`) |
| `PATCH` | `/api/media/:id/trash` | Move media to Trash (`delete_after = now + 48h`) |
| `POST` | `/api/media/:id/restore` | Restore media from Trash |
| `DELETE` | `/api/media/:id` | Permanently delete media from Telegram and Supabase |

## 3. Trash & Bulk Endpoints

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/trash` | List user's trashed media |
| `POST` | `/api/media/bulk-trash` | Move multiple media IDs to Trash (`{ mediaIds: string[] }`) |

## 4. Album Endpoints

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/albums` | List user's albums |
| `POST` | `/api/albums` | Create album (`{ name: string }`) |
| `PATCH` | `/api/albums/:id` | Rename album (`{ name: string }`) |
| `DELETE` | `/api/albums/:id` | Delete album (does not delete underlying media) |
| `POST` | `/api/albums/:id/media` | Add media to album (`{ mediaIds: string[] }`) |
| `DELETE` | `/api/albums/:id/media/:mediaId` | Remove media from album |

## 5. Storage Endpoint

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/storage/summary` | Return `{ totalMedia, photoCount, videoCount, totalBytes, trashedCount }` |

## 6. Common Error Responses

- `400 Bad Request`: Validation error (invalid UUID, missing file, unsupported MIME type).
- `401 Unauthorized`: Missing, expired, or invalid Supabase JWT.
- `403 Forbidden`: Authenticated user does not own the requested resource.
- `404 Not Found`: Media or album does not exist.
- `502 Bad Gateway`: Upstream Telegram MTProto or Supabase failure.
