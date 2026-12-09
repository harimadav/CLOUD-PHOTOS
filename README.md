# Telegram Photos Cloud

> **Project Status:** Phase 7 Complete — Media Upload System (`POST /api/media/upload`, Multer, SHA-256 Idempotency, Telegram Upload Service & Frontend `UploadModal`) Implemented (Media retrieval deferred to Phase 8)

**Telegram Photos Cloud** is a multi-user personal cloud photo and video management web application inspired by Google Photos. It provides a clean, responsive gallery experience where registered users can upload, view, organize, search, download, favorite, and manage their private media libraries.

---

## Problem Statement

Commercial cloud photo storage services impose strict storage quotas and recurring subscription fees, while self-hosted solutions often require managing expensive object storage buckets. Telegram Photos Cloud addresses this by using a dedicated private Telegram channel as the binary media storage layer, paired with Supabase PostgreSQL for metadata and Supabase Auth for multi-user isolation.

---

## Main Objectives

- Provide a Google Photos-like web interface for personal photo and video management.
- Support multiple registered users with strict per-user data isolation.
- Store original, uncompressed photos and videos in a private Telegram channel via the Telegram MTProto API.
- Store media metadata, album relationships, favorites, upload jobs, and trash lifecycle state in Supabase PostgreSQL.
- Preserve original filenames, MIME types, and file sizes.
- Implement a 48-hour Trash retention policy with safe, scheduled permanent deletion.

---

## Key MVP Features

- **Authentication:** User registration, login, logout, and protected routes via Supabase Auth.
- **Media Management:** Upload photos and videos, date-grouped grid gallery, photo preview, video playback, original file download, and filename search.
- **Albums:** Create, rename, and delete albums; add/remove media; view album contents.
- **Favorites:** Mark/unmark media as favorite and view a dedicated Favorites section.
- **Trash Management:** Move media to Trash, view Trash, restore media, and automatically permanently delete eligible media after 48 hours.
- **Bulk Operations:** Multi-select media items and perform bulk move to Trash.
- **Storage Dashboard:** View total media count, photo count, video count, and total storage consumed.
- **User Interface:** Responsive layout with sidebar navigation and Light/Dark themes.

---

## Technology Stack

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React, Vite, JavaScript, Tailwind CSS | Responsive gallery UI, routing, state management, theming |
| Backend | Node.js, Express.js, JavaScript | REST API, auth verification, ownership checks, Telegram & Supabase mediation |
| Database | Supabase PostgreSQL | User profiles, media metadata, albums, upload jobs, RLS |
| Authentication | Supabase Auth | User registration, login, JWT issuance & session management |
| Media Storage | Telegram Private Channel (MTProto API) | Binary storage for original photos and videos |
| Hosting | Render | Web service hosting and scheduled Cron Job for 48-hour Trash cleanup |
| Version Control | Git & GitHub | Source code management and CI/CD integration |

---

## System Architecture Overview

1. **Frontend (React + Vite)** authenticates users via Supabase Auth and communicates with the Express backend using Bearer JWTs.
2. **Backend (Node.js + Express)** verifies JWTs, enforces per-user ownership, records metadata in Supabase PostgreSQL, and mediates all media uploads, streams, downloads, and deletions with Telegram.
3. **Telegram Private Channel** stores the actual photo/video binary files. Telegram credentials and session strings remain strictly on the backend.
4. **Render Cron Job** periodically queries Supabase for trashed media past the 48-hour retention window and safely deletes them from both Telegram and Supabase.

---

## Repository Structure

```text
TELEGRAM PHOTOS CLOUD/
├── frontend/                 # React + Vite + Tailwind CSS client application
│   ├── public/               # Static public assets
│   └── src/                  # Frontend source (components, pages, layouts, hooks, services, context, utils, styles)
├── backend/                  # Node.js + Express.js API server
│   └── src/                  # Backend source (config, routes, controllers, services, middleware, integrations, jobs, validators, utils)
├── docs/                     # Complete Phase 1 architectural & technical documentation
├── .gitignore                # Git exclusion rules
└── README.md                 # Project overview and documentation index
```

---

## Development Roadmap

The project follows a structured 15-phase roadmap:

1. **Phase 1:** Project Understanding, Architecture, Folder Structure and Documentation *(Current)*
2. **Phase 2:** Development Environment Setup
3. **Phase 3:** Supabase Configuration
4. **Phase 4:** Telegram MTProto Integration Proof of Concept
5. **Phase 5:** Backend Foundation
6. **Phase 6:** User Authentication
7. **Phase 7:** Media Upload System
8. **Phase 8:** Media Retrieval System
9. **Phase 9:** Frontend UI Development
10. **Phase 10:** Albums and Favorites
11. **Phase 11:** Trash and Deletion Management
12. **Phase 12:** Search, Bulk Operations and Downloads
13. **Phase 13:** Storage Dashboard and Themes
14. **Phase 14:** Testing and Security
15. **Phase 15:** GitHub and Render Deployment

---

## Documentation Index

- [01-PROJECT-REQUIREMENTS.md](docs/01-PROJECT-REQUIREMENTS.md)
- [02-SYSTEM-ARCHITECTURE.md](docs/02-SYSTEM-ARCHITECTURE.md)
- [03-DATABASE-DESIGN.md](docs/03-DATABASE-DESIGN.md)
- [04-API-SPECIFICATION.md](docs/04-API-SPECIFICATION.md)
- [05-APPLICATION-WORKFLOWS.md](docs/05-APPLICATION-WORKFLOWS.md)
- [06-SECURITY-ARCHITECTURE.md](docs/06-SECURITY-ARCHITECTURE.md)
- [07-TECHNOLOGY-DECISIONS.md](docs/07-TECHNOLOGY-DECISIONS.md)
- [08-DEVELOPMENT-ROADMAP.md](docs/08-DEVELOPMENT-ROADMAP.md)
- [09-PROJECT-WORKFLOW.md](docs/09-PROJECT-WORKFLOW.md)
- [10-ARCHITECTURE-DECISIONS.md](docs/10-ARCHITECTURE-DECISIONS.md)
- [11-ENVIRONMENT-AND-CONFIGURATION.md](docs/11-ENVIRONMENT-AND-CONFIGURATION.md)
- [12-TESTING-STRATEGY.md](docs/12-TESTING-STRATEGY.md)

---

## Local Development Setup (Phase 2)

### Prerequisites
- Node.js (v26.13.0 verified) and npm (v11.20.0 verified)

### Installation
```powershell
cd "C:\INTERNSHIP PROJECTS\TELEGRAM PHOTOS CLOUD\frontend"
npm install

cd "C:\INTERNSHIP PROJECTS\TELEGRAM PHOTOS CLOUD\backend"
npm install
```

### Running Locally (Two Separate Terminals)
- **Terminal 1 (Frontend — `http://localhost:5173`):**
  ```powershell
  cd "C:\INTERNSHIP PROJECTS\TELEGRAM PHOTOS CLOUD\frontend"
  npm run dev
  ```
- **Terminal 2 (Backend — `http://localhost:5000`):**
  ```powershell
  cd "C:\INTERNSHIP PROJECTS\TELEGRAM PHOTOS CLOUD\backend"
  npm run dev
  ```

### Health-Check Endpoint
- `GET http://localhost:5000/api/health` returns JSON status, service name, environment, and ISO timestamp.

---

## Security Notes

- Telegram API credentials (`TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_SESSION`, `TELEGRAM_CHANNEL_ID`) and `SUPABASE_SERVICE_ROLE_KEY` must **never** be exposed to the frontend or committed to version control.
- All media access is strictly scoped to the authenticated owner's `user_id`.
