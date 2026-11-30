# Session Checkpoint — AWS SAA-C03 Exam Simulator

**Date:** 30 November 2026  
**Repo:** `C:\code\awsexam`  
**Stack:** Next.js 16 App Router, TypeScript strict, Tailwind CSS + Radix/shadcn primitives, Prisma 6 + SQLite (`.local-data/simulator.db`, gitignored), OpenAI & Google GenAI SDKs, Vitest, Playwright.

## Current State

- **All P0 + P1 milestones (M0–M6) are complete and verified:**
  - `npm run lint` (0 errors, 0 warnings)
  - `npm run typecheck` (0 errors)
  - `npm run test` (8/8 test files, 26/26 tests passed)
  - `npm run test:e2e` (2 specs, 3/3 Playwright Chromium E2E tests passed, 0 hydration warnings)
  - `npm run build` (56 routes built cleanly)
- **Recent fixes & enhancements included in this checkpoint:**
  - Fixed `src/server/db/client.ts` line 43 (`PRAGMA busy_timeout = 5000;` now uses `$queryRawUnsafe` so SQLite no longer logs `prisma:error`).
  - Added opt-in **Auto-approve drafts passing Blind Independent Review (100% agreement + valid citations)** on `/admin/generate` (conflicts still stay in `/admin/validation`, never auto-approved).
  - Added **Bulk Approve All Checked** (`POST /api/admin/questions/bulk-approve`) and per-row **Quick Approve** on `/admin/validation`.
- **Local runtime data (gitignored, preserved on disk):**
  - `.env` and `.local-data/simulator.db` are intact and excluded from Git.
  - User configured Gemini (`gemini-4-neon` verified) in local encrypted vault; recommended pairing is `gemini / gemini-4-neon` (Generator/Tutor/Repair) + OpenAI Astra 6.2 (Independent Reviewer).
  - Friend sharing uses Git-tracked `bank/approved-bank.json` via `npm run bank:export` and `npm run bank:import` (never commit `.db` or `.env`).

## How to Resume in a New Session

Tell the new session:
> "Read `CHECKPOINT.md` and `IMPLEMENTATION_STATUS.md` first. Everything M0–M6 is already implemented and passing. Here is what I want to do next: ..."

## Common Commands

```powershell
npm run dev                 # Run locally on http://127.0.0.1:3000
npm run bank:validate       # Check real approved counts & domain shortfalls
npm run bank:export         # Export approved questions to bank/approved-bank.json for Git sharing
npm run bank:import         # Preview importing bank/approved-bank.json (-- --commit to import)
npm run db:backup           # Write SHA-256 checksummed secret-free backup to exports/
npm run test                # Vitest unit + integration tests
npm run test:e2e            # Playwright E2E suite
```
