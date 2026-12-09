# 02 — System Architecture

## 1. Overall System Architecture

Telegram Photos Cloud uses a decoupled three-tier architecture:
1. **Frontend:** React + Vite + Tailwind CSS single-page application.
2. **Backend:** Node.js + Express.js REST API server and scheduled cleanup worker.
3. **Data & Storage:** Supabase (PostgreSQL + Auth) for metadata and identity, and a private Telegram channel (via MTProto API) for binary media storage.

```mermaid
flowchart LR
    User["User Browser"] -->|HTTPS / React SPA| FE["Frontend (React + Vite)"]
    FE -->|Auth JWT| SupaAuth["Supabase Auth"]
    FE -->|REST API + Bearer JWT| BE["Backend (Node.js + Express)"]
    BE -->|Verify JWT & Query Metadata| SupaDB["Supabase PostgreSQL"]
    BE -->|MTProto API| TG["Telegram Private Channel"]
    Cron["Render Cron Job"] -->|Query Expired Trash| SupaDB
    Cron -->|Delete Messages| TG
```

## 2. Component Architecture

### 2.1 Frontend Architecture
Located in `frontend/src/`:
- `pages/`: Route-level views (Login, Register, Photos, Albums, Favorites, Trash, Storage).
- `components/`: Reusable UI components (MediaGrid, MediaCard, MediaModal, Sidebar, ThemeToggle).
- `layouts/`: Page shell with responsive sidebar and header.
- `hooks/`: Custom React hooks for media fetching, selection, and theme state.
- `services/`: HTTP client wrappers communicating with the Express backend.
- `context/`: AuthContext and ThemeContext providers.
- `utils/` & `styles/`: Formatting helpers and Tailwind CSS configuration.

### 2.2 Backend Architecture
Located in `backend/src/`:
- `config/`: Environment variable loading and validation.
- `routes/`: Express route definitions (`/api/media`, `/api/albums`, `/api/trash`, `/api/storage`).
- `controllers/`: Request/response handling and HTTP status mapping.
- `services/`: Business logic (upload orchestration, ownership checks, album management, storage stats).
- `middleware/`: JWT authentication, error handling, and upload multipart parsing.
- `integrations/telegram/`: MTProto client wrapper for uploading, streaming/downloading, and deleting channel messages.
- `integrations/supabase/`: Supabase admin/service-role client for database operations and JWT verification.
- `jobs/`: Scheduled 48-hour Trash cleanup job.
- `validators/`: Request payload and file validation schemas.
- `utils/`: Logging, error classes, and helper utilities.

### 2.3 Database & Authentication Architecture
- **Supabase Auth** handles user registration, login, password hashing, and JWT issuance.
- **Supabase PostgreSQL** stores `profiles`, `media`, `albums`, `album_media`, and `upload_jobs`. Row Level Security (RLS) provides defense-in-depth alongside backend ownership checks.

### 2.4 Telegram Integration Architecture
- A dedicated **private Telegram channel** acts as the binary store.
- The backend connects via **MTProto API** (using `teleproto`, the actively maintained fork of GramJS — *pending Phase 4 PoC validation*).
- The frontend never receives Telegram credentials, session strings, or direct Telegram URLs.

### 2.5 Deployment Architecture (Render)
- **Web Service:** Hosts the Node.js/Express backend (and optionally serves the built frontend static assets, or frontend is deployed as a Render Static Site).
- **Cron Job:** A separate Render Cron Job service runs periodically to execute `backend/src/jobs/` cleanup for media trashed > 48 hours.

## 3. Data Flow: Photo Upload & Retrieval

1. **Upload:** User selects a photo in the browser -> Frontend sends `multipart/form-data` with Bearer JWT to `POST /api/media/upload` -> Backend verifies JWT -> Backend creates an `upload_jobs` record (`pending`) -> Backend uploads the file to the private Telegram channel via MTProto -> Telegram returns `message_id` and media reference -> Backend inserts a `media` record in Supabase linked to `user_id` and marks the upload job `completed` -> Backend returns media metadata to Frontend.
2. **Retrieval:** User opens Gallery -> Frontend requests `GET /api/media` -> Backend queries Supabase for `user_id` -> Frontend renders grid -> For each item's preview/download, Frontend requests `GET /api/media/:id/content` or `GET /api/media/:id/download` -> Backend verifies `user_id` ownership -> Backend fetches the file stream from Telegram via MTProto and streams it to the browser.

## 4. Security Boundaries

- **Public Boundary:** Browser <-> Frontend <-> Express API (HTTPS + Supabase JWT).
- **Private Boundary:** Express API <-> Supabase PostgreSQL (Service Role Key) and Express API <-> Telegram (MTProto API ID/Hash/Session).
