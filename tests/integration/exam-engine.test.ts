import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createExamSession,
  finalizeExamSession,
  getExamResults,
  getExamReview,
  getExamSessionForLearner,
  saveExamAnswer,
  startExamSession,
} from "@/server/exam/service";
import { seedSyntheticTestFixtures } from "@/server/fixtures/synthetic-bank";
import { AppHttpError } from "@/server/http/errors";

const TEST_DB_PATH = path.resolve(process.cwd(), ".local-data", "vitest-integration.db");
const TEST_DB_URL = `file:${TEST_DB_PATH.replace(/\\/g, "/")}`;

let db: PrismaClient;

beforeAll(async () => {
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }

  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });

  db = new PrismaClient({
    datasources: { db: { url: TEST_DB_URL } },
  });

  await seedSyntheticTestFixtures(db);
});

afterAll(async () => {
  if (db) await db.$disconnect();
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore Windows handle release lag
      }
    }
  }
});

describe("Exam Engine Integration (SQLite + Transactions + Secrecy)", () => {
  it("blocks production exam creation when 0 real approved items exist", async () => {
    await expect(
      createExamSession(db, {
        mode: "strict_full",
        useTestFixtures: false,
      })
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_APPROVED_ITEMS",
      status: 422,
    });
  });

  it("enforces strict secrecy before submission, idempotent start/save/submit, and deadline rejection", async () => {
    const created = await createExamSession(db, {
      mode: "strict_full",
      seed: "integration-seed-1",
      useTestFixtures: true,
    });

    expect(created.status).toBe("READY");
    expect(created.totalQuestions).toBe(65);
    expect(created.durationMinutes).toBe(130);
    expect(created.items).toHaveLength(65);

    // Secrecy assertion: active payload MUST NOT leak correct keys, explanations, or pilot flags
    const serializedRaw = JSON.stringify(created);
    expect(serializedRaw).not.toContain("correctOptionIds");
    expect(serializedRaw).not.toContain("winningRationale");
    expect(serializedRaw).not.toContain("decidingRule");
    expect(serializedRaw).not.toContain("isPilot");
    expect(serializedRaw).not.toContain('"explanation"');

    // Start exam twice simultaneously / sequentially -> deadline must remain unchanged
    const startTime = new Date("2026-11-28T10:00:00.000Z");
    const started1 = await startExamSession(db, created.id, startTime);
    const started2 = await startExamSession(
      db,
      created.id,
      new Date("2026-11-28T10:05:00.000Z")
    );
    expect(started1.status).toBe("IN_PROGRESS");
    expect(started1.deadlineAt).toBe("2026-11-28T12:10:00.000Z");
    expect(started2.deadlineAt).toBe(started1.deadlineAt);

    // Results and review MUST be blocked while IN_PROGRESS
    await expect(getExamResults(db, created.id, startTime)).rejects.toMatchObject({
      status: 403,
      code: "EXAM_NOT_FINALIZED",
    });
    await expect(getExamReview(db, created.id, startTime)).rejects.toMatchObject({
      status: 403,
      code: "EXAM_NOT_FINALIZED",
    });

    // Save answer with revision 1, then reject stale revision 1 overwrite
    const firstItem = started1.items[0]!;
    const firstOptId = firstItem.options[0]!.id;
    const secondOptId = firstItem.options[1]!.id;

    const saved1 = await saveExamAnswer(
      db,
      created.id,
      firstItem.sessionItemId,
      {
        selectedOptionIds: [firstOptId],
        isFlagged: true,
        answerRevision: 1,
      },
      new Date("2026-11-28T10:01:00.000Z")
    );
    expect(saved1.stale).toBe(false);
    expect(saved1.selectedOptionIds).toEqual([firstOptId]);
    expect(saved1.isFlagged).toBe(true);

    const staleAttempt = await saveExamAnswer(
      db,
      created.id,
      firstItem.sessionItemId,
      {
        selectedOptionIds: [secondOptId],
        isFlagged: false,
        answerRevision: 1, // stale!
      },
      new Date("2026-11-28T10:02:00.000Z")
    );
    expect(staleAttempt.stale).toBe(true);
    expect(staleAttempt.selectedOptionIds).toEqual([firstOptId]);

    // Enforce multi-response selection limit
    const multiItem = started1.items.find((i) => i.type === "multiple")!;
    expect(multiItem).toBeDefined();
    await expect(
      saveExamAnswer(
        db,
        created.id,
        multiItem.sessionItemId,
        {
          selectedOptionIds: multiItem.options.slice(0, 3).map((o) => o.id), // 3 > selectionCount(2)
          answerRevision: 1,
        },
        new Date("2026-11-28T10:03:00.000Z")
      )
    ).rejects.toBeInstanceOf(AppHttpError);

    // Reloading session preserves answers and order
    const reloaded = await getExamSessionForLearner(
      db,
      created.id,
      new Date("2026-11-28T10:15:00.000Z")
    );
    expect(reloaded.items[0]!.selectedOptionIds).toEqual([firstOptId]);
    expect(reloaded.items[0]!.isFlagged).toBe(true);

    // Double submit is strictly idempotent
    const submitTime = new Date("2026-11-28T11:00:00.000Z");
    const res1 = await finalizeExamSession(db, created.id, "user_submit", submitTime);
    const res2 = await finalizeExamSession(
      db,
      created.id,
      "user_submit",
      new Date("2026-11-28T11:05:00.000Z")
    );
    expect(res1).toEqual(res2);
    expect(res1.status).toBe("SUBMITTED");
    expect(res1.rawTotalAll).toBe(65);
    expect(res1.simulatedScoredTotal).toBe(50);
    expect(res1.pilotCount).toBe(15);

    // Post-submit writes are rejected
    await expect(
      saveExamAnswer(
        db,
        created.id,
        firstItem.sessionItemId,
        { selectedOptionIds: [secondOptId], answerRevision: 5 },
        new Date("2026-11-28T11:06:00.000Z")
      )
    ).rejects.toMatchObject({ status: 409, code: "EXAM_ALREADY_FINALIZED" });

    // Review now exposes full per-option explanations, decidingRule, and pilot flags
    const review = await getExamReview(db, created.id, submitTime);
    expect(review.items).toHaveLength(65);
    expect(review.items.filter((i) => i.isPilot)).toHaveLength(15);
    expect(review.items[0]!.options.every((o) => o.explanation.length > 0)).toBe(true);
    expect(review.items[0]!.decidingRule.length).toBeGreaterThan(0);
  });

  it("auto-finalizes as TIMED_OUT and rejects writes after authoritative server deadline", async () => {
    const created = await createExamSession(db, {
      mode: "practice_15",
      seed: "timeout-seed-1",
      useTestFixtures: true,
    });
    const startTime = new Date("2026-11-28T10:00:00.000Z");
    const started = await startExamSession(db, created.id, startTime);

    // 31 minutes later (past 30-minute deadline)
    const afterDeadline = new Date("2026-11-28T10:31:00.000Z");
    await expect(
      saveExamAnswer(
        db,
        created.id,
        started.items[0]!.sessionItemId,
        {
          selectedOptionIds: [started.items[0]!.options[0]!.id],
          answerRevision: 1,
        },
        afterDeadline
      )
    ).rejects.toMatchObject({ status: 409, code: "EXAM_EXPIRED" });

    const result = await getExamResults(db, created.id, afterDeadline);
    expect(result.status).toBe("TIMED_OUT");
    expect(result.timeUsedSeconds).toBe(30 * 60);
    expect(result.timeRemainingSeconds).toBe(0);
  });

  it("deprioritizes questions already attempted in Study Mode so mock exams prefer 100% unseen items", async () => {
    // Pick 4 D1 fixture versions and record StudyAttempt rows on them
    const d1Versions = await db.questionVersion.findMany({
      where: { isTestFixture: true, status: "APPROVED", domainId: "D1" },
      take: 4,
      select: { id: true },
    });
    expect(d1Versions).toHaveLength(4);

    for (const v of d1Versions) {
      await db.studyAttempt.create({
        data: {
          questionVersionId: v.id,
          selectedOptionIdsJson: JSON.stringify(["opt-1"]),
          isCorrect: true,
          timeSpentSeconds: 20,
        },
      });
    }

    const studiedIds = new Set(d1Versions.map((v) => v.id));

    // Assemble a 15-question practice exam (needs 5 D1 items out of 22 total D1 fixtures,
    // so 18 unseen D1 fixtures exist — NONE of the 4 studied D1 items should be picked!)
    const session = await createExamSession(db, {
      mode: "practice_15",
      seed: "unseen-over-studied-seed",
      useTestFixtures: true,
    });

    const sessionItems = await db.examSessionItem.findMany({
      where: { sessionId: session.id },
      select: { questionVersionId: true },
    });
    const pickedStudied = sessionItems.filter((i) => studiedIds.has(i.questionVersionId));
    expect(pickedStudied).toHaveLength(0);
  });
});
