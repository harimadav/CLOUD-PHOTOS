# 09 — Project Workflow

## 1. Development Philosophy
Every phase follows a disciplined engineering cycle:

`UNDERSTAND → PLAN → DESIGN → IMPLEMENT → TEST → VERIFY → DOCUMENT → COMPLETE`

A phase is **never** considered complete merely because files or code were generated; it must satisfy all acceptance criteria and pass physical verification.

## 2. Phase Execution Rules
- **Planning:** Review requirements and dependencies before writing code.
- **Implementation:** Keep changes scoped to the active phase. Follow the established folder structure.
- **Testing & Verification:** Run relevant tests/checks and inspect actual outputs.
- **Documentation:** Update docs if any architectural decision changes during implementation.
- **Git Workflow:** Commit cleanly per phase/feature; never commit `.env` or `.session` files.
- **Phase Gate:** Obtain explicit approval before advancing to the next phase.

## 3. Local Development Workflow
- Run `frontend` (`npm run dev` on `http://localhost:5173`) and `backend` (`npm run dev` on `http://localhost:5000`) in two separate terminals.
- Run `npm run lint` in both `frontend/` and `backend/` before committing changes.
