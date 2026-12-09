# 07 — Technology Decisions

## 1. Approved Technology Stack

| Layer | Technology | Responsibility | Reason |
|---|---|---|---|
| Frontend | React + Vite + JavaScript | SPA UI, routing, state management | Fast dev server, component model, wide ecosystem |
| Styling | Tailwind CSS | Responsive utility-first styling & Dark/Light themes | Rapid UI development with consistent design tokens |
| Backend | Node.js + Express.js + JavaScript | REST API, auth verification, Telegram & Supabase mediation | Unified JS stack, strong streaming support |
| Database | Supabase PostgreSQL | Metadata, ownership, albums, upload jobs, RLS | Managed Postgres with built-in RLS and Auth integration |
| Auth | Supabase Auth | User registration, login, JWT issuance | Secure, managed authentication out of the box |
| Storage | Telegram Private Channel (MTProto) | Binary media storage | High file size limits (up to 2 GB free) without object-storage fees |
| Hosting | Render | Web service & scheduled Cron Job | Simple Git-based deployment and native Cron Jobs |

## 2. MTProto Client Library Evaluation

- **Legacy `telegram` (GramJS):** Officially archived and unmaintained.
- **Recommended `teleproto`:** Actively maintained direct fork of GramJS, written in TypeScript, compatible with Node.js 18+.
- **Validation Status:** *UNVERIFIED — REQUIRES PROOF-OF-CONCEPT VALIDATION in Phase 4* to confirm bot vs. user session behavior, `channels.deleteMessages`, original file preservation (uploading as document vs. photo), and streaming download performance.

## 3. Known Limitations & Unverified Assumptions

- **Telegram Rate Limits:** High-concurrency uploads/downloads may trigger `FLOOD_WAIT` errors; Phase 4 will test this.
- **Original Media Preservation:** Sending photos as standard Telegram photos applies compression; sending as uncompressed documents is proposed and *UNVERIFIED — REQUIRES PROOF-OF-CONCEPT VALIDATION in Phase 4*.
- **Render Cron Jobs:** Evaluated in UTC, billed per-second with a $1/month minimum per cron job service.
