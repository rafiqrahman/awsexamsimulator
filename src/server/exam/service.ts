import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
  DOMAIN_IDS,
  EXAM_GUIDE_METADATA,
  EXAM_PRESETS,
  FULL_EXAM_QUOTAS,
  type DomainId,
  type ExamMode,
} from "@/lib/exam/blueprint";
import {
  assembleExam,
  InsufficientBankError,
  type CandidateQuestionVersion,
} from "@/lib/exam/assembly";
import { gradeExamSession, GRADING_ENGINE_VERSION } from "@/lib/scoring/grader";
import { isDeadlineExpired } from "@/lib/time/clock";
import type {
  ActiveExamSessionView,
  ExamResultSummaryView,
  ExamReviewItemView,
} from "@/lib/schemas/exam";
import type { AnswerOption, Difficulty, QuestionStatus, QuestionType } from "@/lib/schemas/question";
import { ensureSqlitePragmas } from "@/server/db/client";
import { AppHttpError } from "@/server/http/errors";
import {
  safeJsonParse,
  serializeActiveExamSession,
  serializeExamResultSummary,
  serializeExamReview,
} from "@/server/exam/serializers";

export interface BankSummary {
  productionApprovedTotal: number;
  productionApprovedByDomain: Record<DomainId, number>;
  productionShortfallForFullExam: Record<DomainId, number>;
  canStartProductionFullExam: boolean;
  draftCount: number;
  testFixtureApprovedTotal: number;
  testFixtureApprovedByDomain: Record<DomainId, number>;
  canStartTestFixtureFullExam: boolean;
}

export async function getBankSummary(db: PrismaClient): Promise<BankSummary> {
  await ensureSqlitePragmas(db);

  const versions = await db.questionVersion.findMany({
    select: {
      questionId: true,
      domainId: true,
      status: true,
      isTestFixture: true,
    },
  });

  const prodSeen: Record<DomainId, Set<string>> = {
    D1: new Set(),
    D2: new Set(),
    D3: new Set(),
    D4: new Set(),
  };
  const fixtureSeen: Record<DomainId, Set<string>> = {
    D1: new Set(),
    D2: new Set(),
    D3: new Set(),
    D4: new Set(),
  };

  let draftCount = 0;

  for (const v of versions) {
    const domain = v.domainId as DomainId;
    if (!DOMAIN_IDS.includes(domain)) continue;
    if (!v.isTestFixture && v.status !== "APPROVED" && v.status !== "REJECTED" && v.status !== "DEPRECATED") {
      draftCount += 1;
    }
    if (v.status === "APPROVED") {
      if (v.isTestFixture) {
        fixtureSeen[domain].add(v.questionId);
      } else {
        prodSeen[domain].add(v.questionId);
      }
    }
  }

  const productionApprovedByDomain: Record<DomainId, number> = {
    D1: prodSeen.D1.size,
    D2: prodSeen.D2.size,
    D3: prodSeen.D3.size,
    D4: prodSeen.D4.size,
  };

  const productionShortfallForFullExam: Record<DomainId, number> = {
    D1: Math.max(0, FULL_EXAM_QUOTAS.D1.total - productionApprovedByDomain.D1),
    D2: Math.max(0, FULL_EXAM_QUOTAS.D2.total - productionApprovedByDomain.D2),
    D3: Math.max(0, FULL_EXAM_QUOTAS.D3.total - productionApprovedByDomain.D3),
    D4: Math.max(0, FULL_EXAM_QUOTAS.D4.total - productionApprovedByDomain.D4),
  };

  const testFixtureApprovedByDomain: Record<DomainId, number> = {
    D1: fixtureSeen.D1.size,
    D2: fixtureSeen.D2.size,
    D3: fixtureSeen.D3.size,
    D4: fixtureSeen.D4.size,
  };

  const productionApprovedTotal = DOMAIN_IDS.reduce(
    (sum, d) => sum + productionApprovedByDomain[d],
    0
  );
  const testFixtureApprovedTotal = DOMAIN_IDS.reduce(
    (sum, d) => sum + testFixtureApprovedByDomain[d],
    0
  );

  const canStartProductionFullExam = DOMAIN_IDS.every(
    (d) => productionShortfallForFullExam[d] === 0
  );
  const canStartTestFixtureFullExam = DOMAIN_IDS.every(
    (d) => testFixtureApprovedByDomain[d] >= FULL_EXAM_QUOTAS[d].total
  );

  return {
    productionApprovedTotal,
    productionApprovedByDomain,
    productionShortfallForFullExam,
    canStartProductionFullExam,
    draftCount,
    testFixtureApprovedTotal,
    testFixtureApprovedByDomain,
    canStartTestFixtureFullExam,
  };
}

export async function createExamSession(
  db: PrismaClient,
  input: {
    mode: ExamMode;
    seed?: string;
    allowRepeats?: boolean;
    useTestFixtures?: boolean;
  }
): Promise<ActiveExamSessionView> {
  await ensureSqlitePragmas(db);

  const preset = EXAM_PRESETS[input.mode];
  const useTestFixtures = input.useTestFixtures ?? false;
  const seed = input.seed ?? crypto.randomBytes(12).toString("hex");

  const rawVersions = await db.questionVersion.findMany({
    where: {
      status: "APPROVED",
      isTestFixture: useTestFixtures,
    },
    include: {
      _count: {
        select: { examItems: true, studyAttempts: true },
      },
    },
    orderBy: [{ questionId: "asc" }, { version: "desc" }],
  });

  // Only select the latest APPROVED version per logical question
  const latestByQuestion = new Map<string, (typeof rawVersions)[number]>();
  for (const row of rawVersions) {
    if (!latestByQuestion.has(row.questionId)) {
      latestByQuestion.set(row.questionId, row);
    }
  }

  const candidates: CandidateQuestionVersion[] = Array.from(latestByQuestion.values()).map(
    (row) => ({
      id: row.id,
      questionId: row.questionId,
      version: row.version,
      domainId: row.domainId as DomainId,
      taskId: row.taskId,
      difficulty: row.difficulty as Difficulty,
      type: row.type as QuestionType,
      selectionCount: row.selectionCount,
      options: safeJsonParse<AnswerOption[]>(row.optionsJson, []),
      correctOptionIds: safeJsonParse<string[]>(row.correctOptionIdsJson, []),
      status: row.status as QuestionStatus,
      isTestFixture: row.isTestFixture,
      allowOptionShuffle: row.allowOptionShuffle,
      exposureCount: row._count.examItems + row._count.studyAttempts,
    })
  );

  let assembly;
  try {
    assembly = assembleExam({
      mode: input.mode,
      candidates,
      seed,
      useTestFixtures,
    });
  } catch (err) {
    if (err instanceof InsufficientBankError) {
      throw new AppHttpError(
        422,
        err.code,
        err.message,
        {
          shortfalls: err.shortfalls,
          available: err.available,
          required: err.required,
          mode: input.mode,
          useTestFixtures,
        },
        false
      );
    }
    throw err;
  }

  const createdSession = await db.$transaction(async (tx) => {
    const session = await tx.examSession.create({
      data: {
        mode: input.mode,
        examCode: EXAM_GUIDE_METADATA.examCode,
        guideRevision: EXAM_GUIDE_METADATA.guideRevision,
        blueprintSnapshotJson: JSON.stringify({
          examCode: EXAM_GUIDE_METADATA.examCode,
          guideRevision: EXAM_GUIDE_METADATA.guideRevision,
          quotas: assembly.quotas,
          isFullSimulation: preset.isFullSimulation,
        }),
        seed,
        status: "READY",
        useTestFixtures,
        totalQuestions: assembly.totalQuestions,
        scoredCount: assembly.scoredCount,
        pilotCount: assembly.pilotCount,
        durationMinutes: preset.durationMinutes,
        scoringPolicyJson: JSON.stringify({
          gradingEngineVersion: GRADING_ENGINE_VERSION,
          exactSetMultiResponse: true,
          unansweredIncorrect: true,
          awsScaledScoreComputed: false,
        }),
        configJson: JSON.stringify({
          allowRepeats: input.allowRepeats ?? false,
          useTestFixtures,
        }),
      },
    });

    for (const item of assembly.items) {
      const createdItem = await tx.examSessionItem.create({
        data: {
          sessionId: session.id,
          position: item.position,
          questionVersionId: item.questionVersionId,
          shuffledOptionIdsJson: JSON.stringify(item.shuffledOptionIds),
          isPilot: item.isPilot,
        },
      });

      await tx.examAnswer.create({
        data: {
          sessionId: session.id,
          sessionItemId: createdItem.id,
          selectedOptionIdsJson: "[]",
          isFlagged: false,
          answerRevision: 0,
        },
      });
    }

    await tx.examEvent.create({
      data: {
        sessionId: session.id,
        eventType: "created",
        payloadJson: JSON.stringify({
          mode: input.mode,
          totalQuestions: assembly.totalQuestions,
          useTestFixtures,
        }),
      },
    });

    return tx.examSession.findUniqueOrThrow({
      where: { id: session.id },
      include: {
        items: {
          orderBy: { position: "asc" },
          include: {
            questionVersion: true,
            answer: true,
          },
        },
      },
    });
  });

  return serializeActiveExamSession(createdSession, new Date());
}

export async function startExamSession(
  db: PrismaClient,
  sessionId: string,
  now: Date = new Date()
): Promise<ActiveExamSessionView> {
  await ensureSqlitePragmas(db);

  const session = await db.$transaction(async (tx) => {
    const existing = await tx.examSession.findUnique({
      where: { id: sessionId },
    });

    if (!existing) {
      throw new AppHttpError(404, "EXAM_NOT_FOUND", "Exam session not found.");
    }

    if (
      existing.status === "SUBMITTED" ||
      existing.status === "TIMED_OUT" ||
      existing.status === "ABORTED"
    ) {
      throw new AppHttpError(
        409,
        "EXAM_ALREADY_FINALIZED",
        `Exam session is already in terminal state (${existing.status}).`
      );
    }

    if (existing.status === "READY" || existing.status === "CREATED") {
      const deadlineAt = new Date(now.getTime() + existing.durationMinutes * 60_000);
      // Conditional update prevents simultaneous double-start from resetting startedAt/deadlineAt
      const updated = await tx.examSession.updateMany({
        where: {
          id: sessionId,
          status: { in: ["CREATED", "READY"] },
        },
        data: {
          status: "IN_PROGRESS",
          startedAt: now,
          deadlineAt,
        },
      });

      if (updated.count === 1) {
        await tx.examEvent.create({
          data: {
            sessionId,
            eventType: "started",
            payloadJson: JSON.stringify({
              startedAt: now.toISOString(),
              deadlineAt: deadlineAt.toISOString(),
            }),
          },
        });
      }
    }

    return tx.examSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: {
        items: {
          orderBy: { position: "asc" },
          include: {
            questionVersion: true,
            answer: true,
          },
        },
      },
    });
  });

  // If already IN_PROGRESS and expired before this call, auto-finalize cleanly
  if (
    session.status === "IN_PROGRESS" &&
    session.deadlineAt &&
    isDeadlineExpired(session.deadlineAt, now)
  ) {
    await finalizeExamSession(db, sessionId, "timeout", now);
    return getExamSessionForLearner(db, sessionId, now);
  }

  return serializeActiveExamSession(session, now);
}

export async function getExamSessionForLearner(
  db: PrismaClient,
  sessionId: string,
  now: Date = new Date()
): Promise<ActiveExamSessionView> {
  await ensureSqlitePragmas(db);

  let session = await db.examSession.findUnique({
    where: { id: sessionId },
    include: {
      items: {
        orderBy: { position: "asc" },
        include: {
          questionVersion: true,
          answer: true,
        },
      },
    },
  });

  if (!session) {
    throw new AppHttpError(404, "EXAM_NOT_FOUND", "Exam session not found.");
  }

  if (
    session.status === "IN_PROGRESS" &&
    session.deadlineAt &&
    isDeadlineExpired(session.deadlineAt, now)
  ) {
    await finalizeExamSession(db, sessionId, "timeout", now);
    session = await db.examSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: {
        items: {
          orderBy: { position: "asc" },
          include: {
            questionVersion: true,
            answer: true,
          },
        },
      },
    });
  }

  return serializeActiveExamSession(session, now);
}

export async function saveExamAnswer(
  db: PrismaClient,
  sessionId: string,
  sessionItemId: string,
  input: {
    selectedOptionIds?: string[];
    isFlagged?: boolean;
    answerRevision: number;
    timeSpentDeltaSeconds?: number;
  },
  now: Date = new Date()
): Promise<{
  sessionItemId: string;
  selectedOptionIds: string[];
  isFlagged: boolean;
  answerRevision: number;
  stale: boolean;
  savedAt: string;
}> {
  await ensureSqlitePragmas(db);

  const session = await db.examSession.findUnique({
    where: { id: sessionId },
    include: {
      items: {
        where: { id: sessionItemId },
        include: {
          questionVersion: true,
          answer: true,
        },
      },
    },
  });

  if (!session) {
    throw new AppHttpError(404, "EXAM_NOT_FOUND", "Exam session not found.");
  }

  if (session.status === "SUBMITTED" || session.status === "TIMED_OUT") {
    throw new AppHttpError(
      409,
      "EXAM_ALREADY_FINALIZED",
      "Answers cannot be modified after the exam is finalized."
    );
  }

  if (session.status !== "IN_PROGRESS") {
    throw new AppHttpError(
      409,
      "EXAM_NOT_IN_PROGRESS",
      "Exam session has not started yet."
    );
  }

  if (session.deadlineAt && isDeadlineExpired(session.deadlineAt, now)) {
    await finalizeExamSession(db, sessionId, "timeout", now);
    throw new AppHttpError(
      409,
      "EXAM_EXPIRED",
      "Exam time has expired and your session has been automatically submitted."
    );
  }

  const item = session.items[0];
  if (!item) {
    throw new AppHttpError(404, "EXAM_ITEM_NOT_FOUND", "Question item not found in session.");
  }

  const validOptionIds = new Set(
    safeJsonParse<AnswerOption[]>(item.questionVersion.optionsJson, []).map((o) => o.id)
  );

  let nextSelectedIds: string[] | undefined;
  if (input.selectedOptionIds !== undefined) {
    const deduped = Array.from(new Set(input.selectedOptionIds));
    for (const id of deduped) {
      if (!validOptionIds.has(id)) {
        throw new AppHttpError(
          400,
          "INVALID_OPTION_ID",
          `Option ID "${id}" does not belong to this question.`
        );
      }
    }
    if (deduped.length > item.questionVersion.selectionCount) {
      throw new AppHttpError(
        400,
        "SELECTION_LIMIT_EXCEEDED",
        `You may select at most ${item.questionVersion.selectionCount} option(s) for this question.`
      );
    }
    nextSelectedIds = deduped;
  }

  return db.$transaction(async (tx) => {
    const existing = await tx.examAnswer.findUnique({
      where: { sessionItemId },
    });

    const currentRevision = existing?.answerRevision ?? 0;
    if (input.answerRevision <= currentRevision) {
      return {
        sessionItemId,
        selectedOptionIds: existing
          ? safeJsonParse<string[]>(existing.selectedOptionIdsJson, [])
          : [],
        isFlagged: existing?.isFlagged ?? false,
        answerRevision: currentRevision,
        stale: true,
        savedAt: (existing?.changedAt ?? now).toISOString(),
      };
    }

    const updatedSelected =
      nextSelectedIds ??
      (existing ? safeJsonParse<string[]>(existing.selectedOptionIdsJson, []) : []);
    const updatedFlagged =
      input.isFlagged !== undefined ? input.isFlagged : (existing?.isFlagged ?? false);

    const saved = await tx.examAnswer.upsert({
      where: { sessionItemId },
      create: {
        sessionId,
        sessionItemId,
        selectedOptionIdsJson: JSON.stringify(updatedSelected),
        isFlagged: updatedFlagged,
        changedAt: now,
        flaggedAt: updatedFlagged ? now : null,
        answerRevision: input.answerRevision,
        timeSpentSeconds: input.timeSpentDeltaSeconds ?? 0,
      },
      update: {
        selectedOptionIdsJson: JSON.stringify(updatedSelected),
        isFlagged: updatedFlagged,
        changedAt: now,
        flaggedAt:
          input.isFlagged !== undefined ? (updatedFlagged ? now : null) : undefined,
        answerRevision: input.answerRevision,
        timeSpentSeconds:
          input.timeSpentDeltaSeconds !== undefined
            ? { increment: input.timeSpentDeltaSeconds }
            : undefined,
      },
    });

    return {
      sessionItemId,
      selectedOptionIds: updatedSelected,
      isFlagged: saved.isFlagged,
      answerRevision: saved.answerRevision,
      stale: false,
      savedAt: saved.changedAt.toISOString(),
    };
  });
}

export async function finalizeExamSession(
  db: PrismaClient,
  sessionId: string,
  reason: "user_submit" | "timeout" = "user_submit",
  now: Date = new Date()
): Promise<ExamResultSummaryView> {
  await ensureSqlitePragmas(db);

  return db.$transaction(async (tx) => {
    const session = await tx.examSession.findUnique({
      where: { id: sessionId },
      include: {
        result: true,
        items: {
          orderBy: { position: "asc" },
          include: {
            questionVersion: true,
            answer: true,
          },
        },
      },
    });

    if (!session) {
      throw new AppHttpError(404, "EXAM_NOT_FOUND", "Exam session not found.");
    }

    // Idempotent: if already finalized, return exact persisted result without mutation.
    if (
      (session.status === "SUBMITTED" || session.status === "TIMED_OUT") &&
      session.result
    ) {
      return serializeExamResultSummary(session, session.result);
    }

    if (session.status === "CREATED" || session.status === "READY") {
      throw new AppHttpError(
        409,
        "EXAM_NOT_STARTED",
        "Cannot submit an exam session before starting it."
      );
    }

    if (session.status === "ABORTED") {
      throw new AppHttpError(409, "EXAM_ABORTED", "Exam session was aborted.");
    }

    const expired = Boolean(session.deadlineAt && isDeadlineExpired(session.deadlineAt, now));
    const finalStatus = expired || reason === "timeout" ? "TIMED_OUT" : "SUBMITTED";
    const effectiveEndMs =
      finalStatus === "TIMED_OUT" && session.deadlineAt
        ? Math.min(now.getTime(), session.deadlineAt.getTime())
        : now.getTime();
    const startedMs = session.startedAt ? session.startedAt.getTime() : effectiveEndMs;
    const rawElapsedSeconds = Math.max(0, Math.round((effectiveEndMs - startedMs) / 1000));

    const graded = gradeExamSession({
      items: session.items.map((item) => ({
        sessionItemId: item.id,
        domainId: item.questionVersion.domainId as DomainId,
        taskId: item.questionVersion.taskId,
        type: item.questionVersion.type as QuestionType,
        isPilot: item.isPilot,
        correctOptionIds: safeJsonParse<string[]>(
          item.questionVersion.correctOptionIdsJson,
          []
        ),
        selectedOptionIds: item.answer
          ? safeJsonParse<string[]>(item.answer.selectedOptionIdsJson, [])
          : [],
        isFlagged: item.answer?.isFlagged ?? false,
      })),
      durationMinutes: session.durationMinutes,
      timeUsedSeconds: rawElapsedSeconds,
      isFullSimulation: session.mode === "strict_full",
      useTestFixtures: session.useTestFixtures,
    });

    // Conditional transition guarantees single finalization under concurrent submit/timeout calls
    const transition = await tx.examSession.updateMany({
      where: {
        id: sessionId,
        status: "IN_PROGRESS",
      },
      data: {
        status: finalStatus,
        submittedAt: now,
        timeUsedSeconds: graded.timeUsedSeconds,
      },
    });

    if (transition.count === 0) {
      // Another concurrent transaction finalized it — read and return persisted result
      const fresh = await tx.examSession.findUniqueOrThrow({
        where: { id: sessionId },
        include: { result: true },
      });
      if (fresh.result) {
        return serializeExamResultSummary(fresh, fresh.result);
      }
    }

    for (const itemRes of graded.itemResults) {
      await tx.examSessionItem.update({
        where: { id: itemRes.sessionItemId },
        data: {
          isCorrect: itemRes.isCorrect,
          gradedAt: now,
        },
      });
    }

    const resultRow = await tx.examResult.create({
      data: {
        sessionId,
        rawCorrectAll: graded.rawCorrectAll,
        rawTotalAll: graded.rawTotalAll,
        rawPercentAll: graded.rawPercentAll,
        simulatedScoredCorrect: graded.simulatedScoredCorrect,
        simulatedScoredTotal: graded.simulatedScoredTotal,
        simulatedScoredPercent: graded.simulatedScoredPercent,
        timeUsedSeconds: graded.timeUsedSeconds,
        timeRemainingSeconds: graded.timeRemainingSeconds,
        avgSecondsPerQuestion: graded.avgSecondsPerQuestion,
        flaggedCount: graded.flaggedCount,
        unansweredCount: graded.unansweredCount,
        domainBreakdownJson: JSON.stringify(graded.domainBreakdown),
        taskBreakdownJson: JSON.stringify(graded.taskBreakdown),
        typeBreakdownJson: JSON.stringify(graded.typeBreakdown),
        readinessStatus: graded.readinessStatus,
        readinessNotes: graded.readinessNotes,
        gradingEngineVersion: graded.gradingEngineVersion,
        computedAt: now,
      },
    });

    await tx.examEvent.create({
      data: {
        sessionId,
        eventType: finalStatus === "TIMED_OUT" ? "timeout" : "submitted",
        payloadJson: JSON.stringify({
          reason,
          rawCorrectAll: graded.rawCorrectAll,
          rawTotalAll: graded.rawTotalAll,
        }),
      },
    });

    const updatedSession = await tx.examSession.findUniqueOrThrow({
      where: { id: sessionId },
    });

    return serializeExamResultSummary(updatedSession, resultRow);
  });
}

export async function getExamResults(
  db: PrismaClient,
  sessionId: string,
  now: Date = new Date()
): Promise<ExamResultSummaryView> {
  await ensureSqlitePragmas(db);

  const session = await db.examSession.findUnique({
    where: { id: sessionId },
    include: { result: true },
  });

  if (!session) {
    throw new AppHttpError(404, "EXAM_NOT_FOUND", "Exam session not found.");
  }

  if (
    session.status === "IN_PROGRESS" &&
    session.deadlineAt &&
    isDeadlineExpired(session.deadlineAt, now)
  ) {
    return finalizeExamSession(db, sessionId, "timeout", now);
  }

  if ((session.status !== "SUBMITTED" && session.status !== "TIMED_OUT") || !session.result) {
    throw new AppHttpError(
      403,
      "EXAM_NOT_FINALIZED",
      "Results are locked until the exam session is submitted or times out."
    );
  }

  return serializeExamResultSummary(session, session.result);
}

export async function getExamReview(
  db: PrismaClient,
  sessionId: string,
  now: Date = new Date()
): Promise<{ result: ExamResultSummaryView; items: ExamReviewItemView[] }> {
  await ensureSqlitePragmas(db);

  const result = await getExamResults(db, sessionId, now);

  const session = await db.examSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      items: {
        orderBy: { position: "asc" },
        include: {
          questionVersion: {
            include: { evidences: true },
          },
          answer: true,
        },
      },
    },
  });

  return {
    result,
    items: serializeExamReview(session),
  };
}

export async function listExamHistory(db: PrismaClient) {
  await ensureSqlitePragmas(db);

  const sessions = await db.examSession.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      result: true,
    },
  });

  return sessions.map((s) => ({
    id: s.id,
    mode: s.mode,
    status: s.status,
    useTestFixtures: s.useTestFixtures,
    totalQuestions: s.totalQuestions,
    durationMinutes: s.durationMinutes,
    createdAt: s.createdAt.toISOString(),
    startedAt: s.startedAt ? s.startedAt.toISOString() : null,
    deadlineAt: s.deadlineAt ? s.deadlineAt.toISOString() : null,
    submittedAt: s.submittedAt ? s.submittedAt.toISOString() : null,
    rawCorrectAll: s.result?.rawCorrectAll ?? null,
    rawTotalAll: s.result?.rawTotalAll ?? null,
    rawPercentAll: s.result?.rawPercentAll ?? null,
    simulatedScoredCorrect: s.result?.simulatedScoredCorrect ?? null,
    simulatedScoredTotal: s.result?.simulatedScoredTotal ?? null,
    simulatedScoredPercent: s.result?.simulatedScoredPercent ?? null,
    readinessStatus: s.result?.readinessStatus ?? null,
  }));
}
