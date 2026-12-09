# 08 — Development Roadmap

The project follows a strict 15-phase sequence:

| Phase | Title | Objective | Key Deliverables |
|---|---|---|---|
| **1** | Project Understanding, Architecture, Folder Structure & Documentation *(Complete)* | Establish complete technical foundation | Directory tree, 12 docs, `README.md`, `.gitignore` |
| **2** | Development Environment Setup *(Complete)* | Initialize Node/React/Express tooling | `package.json` files, Vite & Tailwind v4 setup, ESLint, `/api/health` |
| **3** | Supabase Configuration *(Complete)* | Provision DB schema & Auth | SQL migrations in `supabase/migrations/`, RLS policies, `supabaseClient.js` |
| **4** | Telegram MTProto Integration Proof of Concept *(Complete)* | Validate Telegram upload/stream/delete | `teleproto` v1.234.0 PoC: auth, upload, SHA-256 download, delete verified |
| **5** | Backend Foundation *(Complete)* | Build Express server skeleton | Env validation, `supabaseAdmin`, JWT `authenticate`, `AppError`, `logger`, `/api/test/protected` |
| **6** | User Authentication & Stitch UI *(Complete)* | Implement frontend Auth, Shell, Theme, Profile & Stitch UI (6.0–6.12) | `AuthContext`, `ThemeContext`, `ProtectedRoute`, `apiClient`, `profileService`, `AppShell`, `SidebarProfile`, all 10 Stitch screens |
| **7** | Media Upload System *(Complete)* | Implement reliable photo/video upload | `POST /api/media/upload`, `multer`, `uploadJobService`, `telegramUploadService`, `UploadModal` |
| **8** | Media Retrieval System | Implement gallery listing & streaming | `GET /api/media`, `/content`, `/download` |
| **9** | Frontend UI Development | Build responsive gallery & preview modal | Sidebar, date-grouped grid, photo/video modal |
| **10** | Albums and Favorites | Implement organization features | Album CRUD, `album_media` endpoints, Favorites toggle/view |
| **11** | Trash and Deletion Management | Implement 48h Trash & Cron cleanup | Trash/restore endpoints, Render Cron Job script |
| **12** | Search, Bulk Operations & Downloads | Implement filename search & bulk Trash | Search bar, multi-select, `POST /api/media/bulk-trash` |
| **13** | Storage Dashboard & Themes | Implement storage stats & Light/Dark mode | `GET /api/storage/summary`, Storage page, ThemeToggle |
| **14** | Testing and Security | Comprehensive QA & security audit | Unit, integration, multi-user isolation, and rate-limit tests |
| **15** | GitHub and Render Deployment | Production deployment & smoke testing | GitHub repo, Render Web Service + Cron Job, live verification |

*Note: Each phase requires explicit completion verification before starting the next phase.*


---

## PHASE 12 — APPLICATION-WIDE THUMBNAIL SYSTEM (REVISED SCOPE)

1. Audit existing thumbnail implementation.
2. Verify and complete photo thumbnail generation.
3. Verify and complete video thumbnail generation.
4. Verify Supabase thumbnail storage and retrieval.
5. Integrate thumbnails into Photos.
6. Integrate thumbnails into Albums.
7. Integrate thumbnails into People.
8. Integrate thumbnails into Trash.
9. Verify media lifecycle and thumbnail integrity.
10. Run complete regression and browser-level verification.
11. Final Phase 12 acceptance audit.

> **PAUSED / OUT OF CURRENT SCOPE:**
> - Large-file chunked upload system, multi-worker upload leases/fencing, upload checkpoint recovery, and distributed upload concurrency.
> - Intelligent temporary thumbnail cache, temporary thumbnail expiration, automatic temporary thumbnail deletion/cleanup, and cache eviction.
> - Telegram `FLOOD_WAIT` protection as a separate Phase 12 feature.
