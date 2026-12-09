# 10 — Architecture Decisions

| ID | Title | Decision | Status | Reasoning |
|---|---|---|---|---|
| ADR-001 | Frontend Stack | React + Vite + JavaScript + Tailwind CSS | Approved | Fast build, component reusability, rapid styling |
| ADR-002 | Backend Stack | Node.js + Express.js + JavaScript | Approved | Unified language with frontend, strong stream handling |
| ADR-003 | Database & Auth | Supabase PostgreSQL + Supabase Auth | Approved | Managed Postgres, built-in RLS, JWT authentication |
| ADR-004 | Media Storage | Shared Private Telegram Channel | Approved | Eliminates object storage costs; per-user isolation enforced in DB/API |
| ADR-005 | Telegram Protocol | MTProto API (`teleproto`) | Pending validation | Supports up to 2 GB files and `channels.deleteMessages`; requires Phase 4 PoC |
| ADR-006 | Original Media Preservation | Upload as uncompressed document | Pending validation | Prevents Telegram photo compression; requires Phase 4 PoC |
| ADR-007 | Hosting & Cleanup | Render Web Service + Render Cron Job | Approved | Native Cron Job support for 48-hour Trash cleanup |
| ADR-008 | Repository Structure | Monorepo (`frontend/`, `backend/`, `docs/`) | Approved | Simplifies coordinated development and documentation |
