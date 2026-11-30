# Implementation Status — AWS SAA-C03 Exam Simulator

**Last updated:** 28 November 2026  
**Completed Milestones:** **M0, M1, M2, M3, M4, M5, M6** (All P0 + P1 scope complete; P2 deferred per agreed roadmap)  
**Verified Production Approved Questions:** `0` *(6 clearly labeled demo `DRAFT` examples seeded; synthetic test fixtures are strictly isolated via `isTestFixture = true` and never counted as verified AWS production questions.)*

## Milestone Progress

| Milestone | Scope | Status |
|---|---|---|
| **M0** | Repo, Next.js App Router, TypeScript strict, Tailwind + shadcn/ui, Prisma SQLite migrations, SAA-C03 Rev 1.1 seed, Windows setup | **Done** |
| **M1** | 65/130 strict exam engine, hidden 50/15 split, quotas (19/17/16/13), timer, autosave, navigation, flags, idempotent submit, results & review, E2E | **Done** |
| **M2** | Question authoring, immutable versioning, source evidence, human approval queue, import/export, Git-shareable bank sync (`bank/`) | **Done** |
| **M3** | OpenAI & Gemini encrypted credentials (AES-256-GCM + scrypt), master passphrase unlock, live Refresh Models, per-role selection, capability test | **Done** |
| **M4** | Durable SQLite generation queue, versioned prompts, blind two-stage cross-provider reviewer, SSRF-safe reference verifier, usage/cost audit | **Done** |
| **M5** | On-the-spot Study Mode, 3-stage Guided Reasoning (offline + optional AI Tutor), targeted practice, unseen-vs-repeat analytics & readiness | **Done** |
| **M6** | Checksummed secret-free backup/restore, zero hydration warnings, full unit/integration/E2E/build release gate & `ACCEPTANCE_REPORT.md` | **Done** |

## Requirements Traceability (`FR-001` – `FR-035`)

| ID | Priority | Requirement | Milestone | Status | Evidence / Blockers |
|---|---|---|---|---|---|
| FR-001 | P0 | 65 questions, 130-minute full mock | M1 | **Done** | `tests/unit/assembly.test.ts`, `tests/integration/exam-engine.test.ts`, `tests/e2e/exam-flow.spec.ts` |
| FR-002 | P0 | Domain quotas with 50 hidden scored + 15 pilot | M1 | **Done** | D1/D2/D3/D4 = 19/17/16/13 (scored 15/13/12/10, pilot 4/4/4/3) + Hamilton short presets verified |
| FR-003 | P0 | Both exact question types (single + multiple response) | M1 | **Done** | Single (4 opts, 1 correct) + Multiple (5+ opts, 2+ correct, capped UI & server check) |
| FR-004 | P0 | Strict exam answer secrecy | M1 | **Done** | Allowlist serializer (`src/server/exam/serializers.ts`); active GET omits keys/rationales/explanations/`isPilot`; 403 on results/review before submit |
| FR-005 | P0 | Persisted deadline/timeout | M1 | **Done** | Server UTC `deadlineAt` in SQLite; after-deadline writes rejected (`409 EXAM_EXPIRED`); fake-clock auto-submit E2E passed |
| FR-006 | P0 | Save/change answers and flags | M1 | **Done** | Optimistic UI + IndexedDB offline queue + idempotent revision-checked PATCH; reload persistence E2E passed |
| FR-007 | P0 | Navigation and final review | M1 | **Done** | Previous/Next, keyboard shortcuts, Navigator modal, `/exam/[sessionId]/review` grid & submit confirmation |
| FR-008 | P0 | Server grading exact sets | M1 | **Done** | Exact-set multi-response grading (no partial credit), unanswered incorrect (`tests/unit/grader.test.ts`) |
| FR-009 | P0 | Raw + simulated scored metrics, no pseudo-AWS score | M1 | **Done** | All-65 primary + Simulated-50 secondary + explicit `720 != 72% raw` disclaimer verified in unit & E2E |
| FR-010 | P0 | Offline-from-remote-provider exam operation | M1 | **Done** | Zero external provider calls during strict exams; immutable local SQLite snapshots |
| FR-011 | P0 | Question versions/approval gate | M2 | **Done** | Immutable `QuestionVersion` history, evidence-gated human approval, reject/quarantine (`tests/integration/question-governance.test.ts`) |
| FR-012 | P0 | Domain shortage prevention | M1/M2 | **Done** | `INSUFFICIENT_APPROVED_ITEMS` (422) with exact per-domain shortfalls verified in unit, integration & E2E |
| FR-013 | P0 | OpenAI API key UI and secure server storage | M3 | **Done** | AES-256-GCM + scrypt vault, masked suffix only, never in responses/backups (`tests/integration/providers-and-secrets.test.ts`, `tests/e2e/full-workflow.spec.ts`) |
| FR-014 | P0 | Gemini API key UI and secure server storage | M3 | **Done** | AES-256-GCM + scrypt vault, masked suffix only, never in responses/backups (`tests/integration/providers-and-secrets.test.ts`, `tests/e2e/full-workflow.spec.ts`) |
| FR-015 | P0 | Live Refresh Models OpenAI | M3 | **Done** | Official OpenAI SDK `/v1/models` live refresh + stale-cache fallback (`tests/integration/providers-and-secrets.test.ts`) |
| FR-016 | P0 | Live Refresh Models Gemini | M3 | **Done** | Official Google GenAI SDK `models.list()` live refresh + `generateContent` filtering + stale-cache fallback |
| FR-017 | P0 | Per-role provider/model selection | M3 | **Done** | Independent Generator / Reviewer / Tutor / Repair selectors in `/settings/providers` & `/api/admin/model-roles` |
| FR-018 | P0 | Test model capability and errors | M3 | **Done** | Minimal structured-output test call, custom model ID validation, unsupported model rejection (`tests/integration/providers-and-secrets.test.ts`) |
| FR-019 | P0 | AI batch generation outside exam | M4 | **Done** | `/admin/generate` + durable worker creating drafts only (never auto-approved) (`tests/integration/generation-and-review.test.ts`, `tests/e2e/full-workflow.spec.ts`) |
| FR-020 | P0 | Source evidence and manual review | M2/M4 | **Done** | Evidence mandatory before approval; `/admin/validation` human gate + `/admin/sources` catalog |
| FR-021 | P0 | Study Mode with explanations | M5 | **Done** | `/study` instant check + per-option explanations + deciding rule + AWS citations (`tests/integration/study-analytics-backup.test.ts`, `tests/e2e/full-workflow.spec.ts`) |
| FR-022 | P0 | Windows local install/run instructions | M0/M6 | **Done** | `README.md` + `scripts/start-local.ps1` (loopback `127.0.0.1`) |
| FR-023 | P1 | Guided Reasoning Mode | M5 | **Done** | `/study/guided` 3-stage workflow (hidden options -> Socratic elimination -> trade-off + what-if), works offline + optional AI Tutor |
| FR-024 | P1 | Independent model review & cross-provider | M4 | **Done** | Blind Stage 1 (no author key sent) + Stage 2 comparison; disagreements escalate to `HUMAN_REVIEW` (`tests/integration/generation-and-review.test.ts`) |
| FR-025 | P1 | Persistent generation queue/cancel/retry | M4 | **Done** | SQLite `GenerationJob`/`GenerationJobItem`, lease tracking, schema repair retry, cancellation (`tests/integration/generation-and-review.test.ts`) |
| FR-026 | P1 | Model usage, optional budget warnings | M4 | **Done** | `LlmCallAudit` token tracking + user-editable `ModelPriceCatalog` (shows token-only notice when pricing unknown) |
| FR-027 | P1 | Reference freshness/issue/quarantine | M2/M4 | **Done** | Quarantine + `QuestionIssue` tracking + SSRF-allowlisted AWS doc reachability verifier (`src/server/ai/review/reference-checker.ts`) |
| FR-028 | P1 | Topic/task weakness analytics, unseen split | M5 | **Done** | `/analytics` & `/api/analytics` separating unseen first attempts vs repeats, weakest tasks, misconceptions |
| FR-029 | P1 | History and CSV/JSON export | M1/M5 | **Done** | `/results` assessment history + sanitized CSV/JSON export on results page + Git-shareable bank export |
| FR-030 | P1 | Secure backup/restore | M6 | **Done** | `/settings/data`, `/api/admin/backups`, `npm run db:backup` with SHA-256 checksum & zero secret leakage (`tests/integration/study-analytics-backup.test.ts`) |
| FR-031 | P1 | Keyboard accessibility/responsive layout | M1/M6 | **Done** | Keyboard nav, visible focus rings, ARIA roles/labels, icon+text state indicators (no color-only), responsive layouts |
| FR-032 | P2 | Flashcards/spaced review | P2 | Deferred | Deferred per agreed scope |
| FR-033 | P2 | Optional PWA cached shell | P2 | Deferred | Deferred per agreed scope |
| FR-034 | P2 | Third-party LLM gateways | P2 | Deferred | Deferred per agreed scope (separate security ADR required) |
| FR-035 | P2 | Exam-date study planner enhancements | P2 | Partial/Deferred | Basic target exam date & Phase A–D planner live in `/analytics`; advanced daily calendar deferred as P2 |
