# 01 — Project Requirements

## 1. Project Introduction

**Telegram Photos Cloud** is a multi-user personal cloud photo and video management web application inspired by Google Photos. It provides a modern, responsive web gallery where registered users can upload, organize, search, preview, download, favorite, and manage their personal photo and video libraries.

Media binaries are stored in a dedicated private Telegram channel via the Telegram MTProto API, while application metadata, user ownership, albums, favorites, upload tracking, and trash lifecycle state are stored in Supabase PostgreSQL.

## 2. Problem Statement

Users seeking private cloud storage for photos and videos face either recurring subscription costs on commercial platforms or high object-storage bills when self-hosting. Telegram Photos Cloud solves this by decoupling metadata management (Supabase PostgreSQL) from binary media storage (a private Telegram channel), while enforcing strict multi-user isolation so each user only accesses their own media.

## 3. Project Objectives

- Deliver a clean, responsive, Google Photos-inspired web interface.
- Support multiple registered users with strict per-user data isolation.
- Preserve original uploaded photos and videos (filename, MIME type, file size, and uncompressed quality).
- Provide reliable upload tracking, media retrieval, album organization, favorites, filename search, bulk Trash actions, and storage statistics.
- Enforce a 48-hour Trash retention policy with scheduled permanent deletion.

## 4. Target Users

- Individual users who want a private, organized web gallery for their personal photos and videos.
- Multi-user households or small groups sharing a single deployed instance where each user maintains a completely isolated library.

## 5. User Roles

| Role | Description | Capabilities |
|---|---|---|
| Authenticated User | Registered and logged-in user | Upload, view, preview, play, download, search, favorite, organize albums, trash/restore own media, view own storage summary |
| Unauthenticated Visitor | User without a valid session | Access login and registration pages only; all media and API routes are denied |

## 6. Functional Requirements

### 6.1 Authentication
- User registration via Supabase Auth.
- User login and logout.
- Protected frontend routes and backend API endpoints.
- Strict user-specific media access.

### 6.2 Media Management
- Upload photos and videos.
- Display uploaded media in a responsive grid gallery grouped by date.
- Preview photos and play supported videos.
- Download original uploaded files with original filename and MIME type.
- Search media by filename.

### 6.3 Albums
- Create, rename, and delete albums.
- Add media to albums and remove media from albums.
- View album contents.

### 6.4 Favorites
- Mark and unmark media as favorite.
- View favorite media in a dedicated Favorites view.

### 6.5 Trash Management
- Move media to Trash (soft delete).
- View trashed media.
- Restore media from Trash.
- Permanently delete eligible media after 48 hours in Trash via a scheduled cleanup job.

### 6.6 Bulk Operations
- Select multiple media items in the gallery.
- Perform bulk move to Trash.

### 6.7 Storage Dashboard
- Display total media count, photo count, video count, and total storage consumed based on recorded file sizes.

### 6.8 User Interface
- Light theme and Dark theme toggle.
- Responsive design for desktop and mobile viewports.
- Sidebar navigation between Photos, Albums, Favorites, Trash, and Storage Dashboard.

## 7. Non-Functional Requirements

- **Security:** Strict multi-user isolation; zero exposure of Telegram credentials or Supabase service-role keys to the client.
- **Reliability:** Upload job tracking, idempotency, retry handling, and safe Trash cleanup without leaving orphaned records.
- **Performance:** Paginated gallery queries and efficient database indexing.
- **Maintainability:** Clear separation of concerns between `frontend/`, `backend/`, and `docs/`.

## 8. MVP Scope & Excluded Features

### Included in MVP
All functional requirements listed in Section 6.

### Excluded from Initial MVP (Possible Future Enhancements)
- AI-based image recognition or facial recognition.
- AI-powered semantic search.
- Duplicate image detection.
- Public media sharing or public album links.
- Slideshow functionality and advanced photo editing.
- Automatic mobile gallery synchronization or native Android/iOS apps.
- Social networking features.

## 9. System Constraints & Assumptions

- **Storage Layer:** A single shared private Telegram channel stores media for all users, with ownership enforced in Supabase PostgreSQL and the Express backend.
- **Retention Policy:** The 48-hour Trash retention policy is an application requirement, not a Telegram API limitation.
- **Original Quality:** Preserving original media without Telegram photo compression requires sending files as documents/uncompressed media — *UNVERIFIED — REQUIRES PROOF-OF-CONCEPT VALIDATION in Phase 4*.

## 10. Acceptance Criteria

1. Users can register, log in, log out, and access only their own media.
2. Photos and videos upload reliably, preserve original metadata, and render in a date-grouped gallery.
3. Albums, Favorites, Filename Search, Bulk Trash, and Storage Dashboard function as specified.
4. Media in Trash is restorable within 48 hours and permanently deleted from both Telegram and Supabase after 48 hours.
