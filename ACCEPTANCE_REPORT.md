# Acceptance Report — AWS SAA-C03 Examination Simulator (v1.0)

**Date:** 28 November 2026  
**Platform:** Windows 11/10 (`win32`, Node `v24.15.0`, npm `11.17.0`, SQLite + Prisma `6.19.3`, Next.js `16.4.6`)  
**Exam Blueprint:** AWS Certified Solutions Architect – Associate (`SAA-C03`), Exam Guide Revision **1.1** (29 October 2026)  
**Bind Address:** `127.0.0.1:3000` (local loopback only)

---

## 1. Real Verified Question Bank Count (Honest Disclosure)

- **Human-Approved Production Questions:** **`0`** (fresh database baseline).
- **Seeded Demo Draft Examples:** `6` (`status = DRAFT`, `isTestFixture = false` — usable for Study/Guided Mode preview, strictly excluded from production exam assembly).
- **Synthetic Engine Test Fixtures:** `0` by default (80 explicitly badged `[SYNTHETIC TEST FIXTURE — ENGINE VERIFICATION ONLY]` items can be seeded via `npm run seed:test-fixtures` or `/exam/setup` solely to test the 65-question / 130-minute exam engine; they are isolated via `isTestFixture = true` and never counted as approved production questions).

---

## 2. QA Release Gate Verification Results

All mandatory quality gates executed and passed cleanly on the final codebase:

| Gate Command | Outcome | Summary |
|---|---|---|
| `npm run lint` | **PASS** | 0 errors, 0 warnings |
| `npm run typecheck` | **PASS** | `tsc --noEmit` strict mode, 0 errors |
| `npm run test` | **PASS** | 8 test files passed, 25/25 unit & integration tests passed |
| `npm run test:e2e` | **PASS** | 2 Playwright E2E spec files, 3/3 Chromium browser E2E scenarios passed (0 hydration warnings) |
| `npm run build` | **PASS** | Production Next.js Turbopack build succeeded cleanly across all 55 routes |

---

## 3. Verified Functional & Security Guarantees

1. **Strict Exam Blueprint & Quotas (`FR-001`, `FR-002`, `FR-003`, `FR-012`):**
   - Full exam: 65 questions / 130 minutes, deterministic domain split D1=19 (15+4), D2=17 (13+4), D3=16 (12+4), D4=13 (10+3).
   - Short presets (15q/30m, 30q/60m) use Hamilton largest-remainder apportionment with 0 invented pilot items.
   - Single-choice (4 options, 1 correct) and multiple-response (5+ options, 2+ correct, exact-set grading, capped UI checkboxes).
   - Production exam assembly fails cleanly (`422 INSUFFICIENT_APPROVED_ITEMS`) with exact per-domain shortfalls when `<65` approved production questions exist.
2. **Strict Exam Secrecy & Offline Resilience (`FR-004`, `FR-005`, `FR-006`, `FR-007`, `FR-010`):**
   - Active exam API payloads are built via a strict allowlist serializer; `correctOptionIds`, per-option `explanation`, `winningRationale`, `decidingRule`, `evidence`, and `isPilot` are never transmitted before session closure.
   - `/api/exams/:id/results` and `/api/exams/:id/review` return `403 EXAM_NOT_FINALIZED` while active.
   - Authoritative server UTC `deadlineAt` survives page reload and rejects post-deadline writes (`409 EXAM_EXPIRED`); fake-clock expiration triggers idempotent auto-submission exactly once.
   - Zero remote AI/network calls during strict exam sessions.
3. **Honest Scoring (`FR-008`, `FR-009`):**
   - Primary metric: All-65 raw score. Secondary metric: Simulated-50 scored subset.
   - Explicit notice throughout UI that official AWS passing score `720` is a scaled score, **not** 72% raw, and no pass guarantee is claimed.
4. **Encrypted OpenAI & Gemini Credentials + Dynamic Model Discovery (`FR-013`–`FR-018`):**
   - Keys encrypted at rest via AES-256-GCM + `scrypt` memory-hard KDF unlocked by master passphrase (`HttpOnly; SameSite=Strict` session cookie; never persisted to disk).
   - Plaintext API keys never appear in client bundles, API responses, logs, SQLite plaintext columns, or backups/exports.
   - Live **Refresh Models** implemented independently for OpenAI (`openai` SDK) and Google Gemini (`@google/genai` SDK) with offline cache + stale fallback on error, custom model ID support, minimal structured-output capability testing, and independent Generator/Reviewer/Tutor/Repair role assignment.
5. **Durable Generation, Blind Cross-Provider Review & Governance (`FR-011`, `FR-019`, `FR-020`, `FR-024`–`FR-027`):**
   - Durable SQLite job queue with cancellation, schema-repair retry, and token/cost audit (`LlmCallAudit` + user-editable `ModelPriceCatalog`).
   - Blind Stage 1 reviewer receives ONLY stem + options (verified by test); disagreements escalate to `HUMAN_REVIEW`; no AI draft ever auto-approves.
   - Immutable `QuestionVersion` history: edits create new versions requiring re-approval while keeping historical attempts reproducible.
   - Git-shareable sanitized bank workflow (`bank/approved-bank.json` via `npm run bank:export` / `npm run bank:import`) allows sharing reviewed questions with a friend via Git without secrets or SQLite merge conflicts.
6. **On-the-Spot Studying, Guided Reasoning, Analytics & Backups (`FR-021`, `FR-023`, `FR-028`–`FR-031`):**
   - Study Mode (`/study`) reveals immediate per-option explanations ("why right / why each other option is wrong"), deciding rule, and AWS citations.
   - 3-stage Guided Reasoning (`/study/guided`) works fully offline with static prompts and optionally integrates the configured Tutor model.
   - Analytics (`/analytics`) separates unseen (first-attempt) accuracy from repeat attempts, surfaces weakest tasks & misconceptions, and offers a configurable target exam date.
   - Checksummed backups (`/api/admin/backups`, `npm run db:backup`) exclude all secrets and reject corrupted/tampered files on restore.

---

## 4. Known Limitations & Post-v1 Roadmap

- **Building the Approved Question Bank:** On fresh install there are `0` human-approved production questions. Populate your bank by configuring your OpenAI and/or Gemini keys in `/settings/providers`, generating drafts in `/admin/generate`, verifying AWS citations, and approving items in `/admin/validation` (or importing a friend's `bank/approved-bank.json`).
- **Live Provider Verification:** CI/automated tests use deterministic mocked OpenAI & Gemini adapters; once you enter your real OpenAI and/or Gemini keys in `/settings/providers`, click **Test Connection → Refresh Models → Test Selected Model** to verify live account access and model compatibility.
- **Deferred P2 Features:** Flashcards/spaced-repetition deck (`FR-032`), optional PWA shell (`FR-033`), and third-party LLM gateways (`FR-034`) remain intentionally deferred per agreed v1 scope.
- **API Keys Transmitted Beyond Intended Vendors:** **No.** Credentials stay server-side and are sent exclusively to official OpenAI (`api.openai.com`) or Google Gemini (`generativelanguage.googleapis.com`) endpoints via their official SDKs when invoked by unlocked admin actions.
