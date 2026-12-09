# 12 — Testing Strategy

> **Status:** No tests have been executed in Phase 1. This document defines the testing strategy for Phases 4–15.

## 1. Testing Layers
- **Unit Testing:** Backend validators, utility functions, storage calculation logic, and frontend hooks.
- **Integration & API Testing:** Express routes (`/api/media`, `/api/albums`, `/api/trash`, `/api/storage`) with mocked or test-environment Supabase/Telegram clients.
- **Multi-User Isolation Testing:** Automated tests verifying User A cannot read, stream, download, favorite, trash, or delete User B's media or albums (expecting `403` or `404`).
- **Telegram PoC & Upload/Download Testing (Phase 4 & 7-8):** Verify original file size, MIME type, filename preservation, and `channels.deleteMessages` behavior.
- **Trash & Scheduled Cleanup Testing (Phase 11):** Verify 48-hour eligibility window, restore behavior, and safe retry when Telegram deletion fails.
- **Deployment Smoke Testing (Phase 15):** Verify live Render Web Service healthcheck, auth flow, upload, preview, and Cron Job execution.
