# AWS SAA-C03 Examination Simulator (Local-First)

Independent, local-first practice examination simulator for **AWS Certified Solutions Architect – Associate (SAA-C03)**, aligned to Exam Guide **Revision 1.1 (29 October 2026)**.

> **Important disclaimer:** This is an independent AWS-style practice simulator, not affiliated with or endorsed by AWS or Pearson VUE. Official AWS passing score **720** (on a 100–1000 scale) is a proprietary scaled score — **not** 72% raw accuracy. This application never invents official AWS scaled scores or guarantees exam outcomes.

## Key Principles

- **Localhost-only by default:** Binds strictly to `127.0.0.1:3000` (never exposed on LAN by default).
- **Offline exam execution:** Strict mock exams run against an immutable local SQLite snapshot with zero external AI or internet calls.
- **Exact blueprint simulation:** Full strict mock = **65 questions / 130 minutes** with **50 internally scored + 15 hidden pilot** items across SAA-C03 domains:
  - D1 Security (30%): 15 scored + 4 pilot = **19**
  - D2 Resilience (26%): 13 scored + 4 pilot = **17**
  - D3 Performance (24%): 12 scored + 4 pilot = **16**
  - D4 Cost Optimization (20%): 10 scored + 3 pilot = **13**
- **Strict answer secrecy:** Correct answers, per-option explanations, rationales, and pilot flags are never sent to the browser before session submission.
- **Honest bank tracking:** Verified production approved questions (`0` on fresh install) are tracked separately from synthetic engine test fixtures.

## Windows Setup & Run Instructions

### Prerequisites
- Windows 10/11
- Node.js 22+ (tested on Node v24.15.0) & npm
- Microsoft Edge or Google Chrome

### Quick Start (PowerShell)

```powershell
# 1. Install dependencies
npm install

# 2. Copy local environment file (if not already present)
Copy-Item .env.example .env

# 3. Apply SQLite migrations and seed SAA-C03 Rev 1.1 blueprint metadata
npx prisma migrate deploy
npm run db:seed

# 4. Run locally on 127.0.0.1:3000 (development mode)
npm run dev
```

Or use the included Windows launcher script:

```powershell
# Development server on http://127.0.0.1:3000
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1 -Dev

# Production build & local server on http://127.0.0.1:3000
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
```

### Testing the M1 Exam Engine with Synthetic Test Fixtures

On a fresh database, there are **0 approved production questions**, so production full-exam creation is intentionally blocked with exact per-domain shortfalls. To exercise the 65-question / 130-minute exam engine locally:

```powershell
# Seed 80 clearly badged NON-PRODUCTION synthetic test fixtures
npm run seed:test-fixtures

# Remove synthetic test fixtures anytime
npm run seed:test-fixtures -- --clear
```

You can also toggle synthetic fixtures from `/exam/setup`.

## Verification Commands

```powershell
npm run lint
npm run typecheck
npm run test
npm run test:e2e
npm run build
```

## Sharing with a Friend via Git

- **Never commit `.env`, `.local-data/simulator.db`, or API keys.** These are gitignored to protect your personal exam history and encrypted credentials and to avoid binary SQLite merge conflicts.
- Approved questions and AWS source references will be synced through sanitized, Git-tracked JSON files (`bank/`, implemented in M2) so collaborators can share reviewed question banks cleanly via `git pull`.

## Project Status

See `IMPLEMENTATION_STATUS.md` for milestone progress (`M0`–`M6`) and requirement traceability (`FR-001`–`FR-035`).
