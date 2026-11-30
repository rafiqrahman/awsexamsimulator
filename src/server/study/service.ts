import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  DOMAIN_IDS,
  DOMAINS,
  TASK_BY_ID,
  type DomainId,
} from "@/lib/exam/blueprint";
import { isAnswerCorrect } from "@/lib/scoring/grader";
import type { AnswerOption, QuestionType } from "@/lib/schemas/question";
import { ensureSqlitePragmas } from "@/server/db/client";
import { safeJsonParse } from "@/server/exam/serializers";
import { AppHttpError } from "@/server/http/errors";
import { getProviderAdapter } from "@/server/ai/registry";
import {
  recordLlmAudit,
  resolveModelForRole,
  resolveProviderApiKey,
} from "@/server/ai/service";
import {
  buildSocraticTutorPrompt,
  SOCRATIC_TUTOR_JSON_SCHEMA,
} from "@/server/ai/prompts/templates";

export const CreateStudySetSchema = z.object({
  domainId: z.enum(["ALL", "D1", "D2", "D3", "D4"]).default("ALL"),
  taskId: z.string().optional(),
  difficulty: z.enum(["ALL", "easy", "medium", "hard"]).default("ALL"),
  filter: z.enum(["all", "unseen", "missed"]).default("all"),
  count: z.number().int().min(1).max(30).default(10),
  /**
   * Allows studying clearly labeled demo draft examples on first run when 0 approved items exist
   * (Spec §4.1 & §17.3 #1). Never used in strict exam assembly.
   */
  allowDemoDraftsFallback: z.boolean().default(true),
});

export const SubmitStudyAttemptSchema = z.object({
  questionVersionId: z.string().min(1),
  selectedOptionIds: z.array(z.string().min(1)).min(1),
  confidence: z.number().int().min(1).max(3).optional(),
  timeSpentSeconds: z.number().int().min(0).max(3600).default(0),
  reasoningStage: z
    .object({
      identifiedPriority: z.string().optional(),
      learnerReasoning: z.string().max(1500).optional(),
      eliminatedNotes: z.string().max(1500).optional(),
    })
    .optional(),
});

export interface StudyQuestionItemView {
  questionVersionId: string;
  questionId: string;
  domainId: DomainId;
  taskId: string;
  taskTitle: string;
  difficulty: string;
  type: QuestionType;
  selectionCount: number;
  stem: string;
  options: Array<{ id: string; text: string }>;
  isDemoDraft: boolean;
  previouslySeen: boolean;
  requirementTags: string[];
  awsServices: string[];
}

export async function createStudySet(
  db: PrismaClient,
  rawInput: z.infer<typeof CreateStudySetSchema>
) {
  await ensureSqlitePragmas(db);
  const input = CreateStudySetSchema.parse(rawInput);

  // 1. Prefer real APPROVED non-fixture questions
  let versions = await db.questionVersion.findMany({
    where: {
      isTestFixture: false,
      status: "APPROVED",
      ...(input.domainId !== "ALL" ? { domainId: input.domainId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      ...(input.difficulty !== "ALL" ? { difficulty: input.difficulty } : {}),
    },
    orderBy: [{ questionId: "asc" }, { version: "desc" }],
    include: {
      studyAttempts: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });

  let usingDemoDrafts = false;
  if (versions.length === 0 && input.allowDemoDraftsFallback) {
    versions = await db.questionVersion.findMany({
      where: {
        isTestFixture: false,
        status: { in: ["DRAFT", "SCHEMA_VALID", "TECHNICALLY_CHECKED", "HUMAN_REVIEW"] },
        ...(input.domainId !== "ALL" ? { domainId: input.domainId } : {}),
        ...(input.taskId ? { taskId: input.taskId } : {}),
        ...(input.difficulty !== "ALL" ? { difficulty: input.difficulty } : {}),
      },
      orderBy: [{ questionId: "asc" }, { version: "desc" }],
      include: {
        studyAttempts: {
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
    });
    usingDemoDrafts = versions.length > 0;
  }

  // Deduplicate to latest version per questionId
  const latestMap = new Map<string, (typeof versions)[number]>();
  for (const v of versions) {
    if (!latestMap.has(v.questionId)) latestMap.set(v.questionId, v);
  }
  let pool = Array.from(latestMap.values());

  // Also inspect missed exam items if filter === "missed"
  if (input.filter === "missed") {
    const missedExamVersionIds = new Set(
      (
        await db.examSessionItem.findMany({
          where: { isCorrect: false },
          select: { questionVersionId: true },
        })
      ).map((i) => i.questionVersionId)
    );
    pool = pool.filter(
      (v) =>
        missedExamVersionIds.has(v.id) ||
        v.studyAttempts.some((a) => !a.isCorrect)
    );
  } else if (input.filter === "unseen") {
    pool = pool.filter((v) => v.studyAttempts.length === 0);
  } else {
    // Prioritize unseen first
    pool.sort((a, b) => a.studyAttempts.length - b.studyAttempts.length);
  }

  const selected = pool.slice(0, input.count);

  const items: StudyQuestionItemView[] = selected.map((v) => {
    const options = safeJsonParse<AnswerOption[]>(v.optionsJson, []);
    return {
      questionVersionId: v.id,
      questionId: v.questionId,
      domainId: v.domainId as DomainId,
      taskId: v.taskId,
      taskTitle: TASK_BY_ID[v.taskId]?.title ?? `Task ${v.taskId}`,
      difficulty: v.difficulty,
      type: v.type as QuestionType,
      selectionCount: v.selectionCount,
      stem: v.stem,
      options: options.map((o) => ({ id: o.id, text: o.text })),
      isDemoDraft: v.status !== "APPROVED",
      previouslySeen: v.studyAttempts.length > 0,
      requirementTags: safeJsonParse<string[]>(v.requirementTagsJson, []),
      awsServices: safeJsonParse<string[]>(v.awsServicesJson, []),
    };
  });

  return {
    customPracticeNotice:
      "Custom Study / Targeted Practice — not a full 65-question exam simulation.",
    usingDemoDrafts,
    totalAvailable: pool.length,
    items,
  };
}

export async function submitStudyAttempt(
  db: PrismaClient,
  rawInput: z.infer<typeof SubmitStudyAttemptSchema>
) {
  await ensureSqlitePragmas(db);
  const input = SubmitStudyAttemptSchema.parse(rawInput);

  const qv = await db.questionVersion.findUnique({
    where: { id: input.questionVersionId },
    include: {
      evidences: true,
      _count: { select: { studyAttempts: true } },
    },
  });

  if (!qv) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question version not found.");
  }

  const options = safeJsonParse<AnswerOption[]>(qv.optionsJson, []);
  const correctOptionIds = safeJsonParse<string[]>(qv.correctOptionIdsJson, []);
  const isCorrect = isAnswerCorrect(
    qv.type as QuestionType,
    input.selectedOptionIds,
    correctOptionIds
  );
  const isFirstAttempt = qv._count.studyAttempts === 0;
  const now = new Date();

  const attempt = await db.$transaction(async (tx) => {
    const created = await tx.studyAttempt.create({
      data: {
        questionVersionId: qv.id,
        selectedOptionIdsJson: JSON.stringify(input.selectedOptionIds),
        isCorrect,
        confidence: input.confidence ?? null,
        timeSpentSeconds: input.timeSpentSeconds,
        reasoningStageJson: input.reasoningStage
          ? JSON.stringify(input.reasoningStage)
          : null,
      },
    });

    // Update LearningMastery for domain & task (separating first-attempt vs repeat; Spec §14.2)
    const keysToUpdate: Array<{ key: string; kind: string }> = [
      { key: `domain:${qv.domainId}`, kind: "domain" },
      { key: `task:${qv.taskId}`, kind: "task" },
    ];
    for (const tag of safeJsonParse<string[]>(qv.misconceptionTagsJson, [])) {
      keysToUpdate.push({ key: `misconception:${tag}`, kind: "misconception" });
    }

    for (const entry of keysToUpdate) {
      await tx.learningMastery.upsert({
        where: { key: entry.key },
        create: {
          key: entry.key,
          kind: entry.kind,
          attempts: 1,
          correct: isCorrect ? 1 : 0,
          firstAttemptTotal: isFirstAttempt ? 1 : 0,
          firstAttemptCorrect: isFirstAttempt && isCorrect ? 1 : 0,
          lastAttemptAt: now,
        },
        update: {
          attempts: { increment: 1 },
          correct: isCorrect ? { increment: 1 } : undefined,
          firstAttemptTotal: isFirstAttempt ? { increment: 1 } : undefined,
          firstAttemptCorrect: isFirstAttempt && isCorrect ? { increment: 1 } : undefined,
          lastAttemptAt: now,
        },
      });
    }

    return created;
  });

  const correctSet = new Set(correctOptionIds);
  const selectedSet = new Set(input.selectedOptionIds);
  const domain = DOMAINS[qv.domainId as DomainId];
  const reqTags = safeJsonParse<string[]>(qv.requirementTagsJson, []);
  const misconceptionTags = safeJsonParse<string[]>(qv.misconceptionTagsJson, []);

  return {
    attemptId: attempt.id,
    isCorrect,
    isFirstAttempt,
    correctOptionIds,
    selectedOptionIds: input.selectedOptionIds,
    winningRationale: qv.winningRationale,
    decidingRule: qv.decidingRule,
    tradeOffSummary: {
      dominantDomain: `${qv.domainId} — ${domain.title}`,
      keyRequirements: reqTags.length > 0 ? reqTags : [TASK_BY_ID[qv.taskId]?.title ?? qv.taskId],
      misconceptionTags,
      whatIfPrompt: `What-if check: How would your architecture change if the primary constraint shifted away from "${reqTags[0] ?? domain.shortTitle}" toward strict cost minimization or ultra-low RTO?`,
    },
    options: options.map((o) => ({
      id: o.id,
      text: o.text,
      explanation: o.explanation,
      isCorrect: correctSet.has(o.id),
      isSelected: selectedSet.has(o.id),
    })),
    evidence: qv.evidences.map((e) => ({
      sourceTitle: e.sourceTitle,
      url: e.url,
      relevantFact: e.relevantFact,
      verificationStatus: e.verificationStatus,
    })),
  };
}

export async function getGuidedTutorGuidance(
  db: PrismaClient,
  input: {
    questionVersionId: string;
    selectedOptionIds: string[];
    userReasoning?: string;
    stage: "hint" | "explain";
  },
  masterKey?: Buffer | null
) {
  await ensureSqlitePragmas(db);
  const qv = await db.questionVersion.findUnique({
    where: { id: input.questionVersionId },
  });
  if (!qv) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question version not found.");
  }

  const options = safeJsonParse<AnswerOption[]>(qv.optionsJson, []);
  const correctIds = safeJsonParse<string[]>(qv.correctOptionIdsJson, []);
  const reqTags = safeJsonParse<string[]>(qv.requirementTagsJson, []);
  const domain = DOMAINS[qv.domainId as DomainId];

  // Static offline fallback always works without API keys or internet (Spec §4.4)
  const staticFallback = {
    source: "offline_static" as const,
    guidance:
      input.stage === "hint"
        ? `Focus on ${domain.title} (Task ${qv.taskId}). Identify which option satisfies ALL stated constraints (${reqTags.join(", ") || domain.shortTitle}) with the least unnecessary risk or operational overhead. Eliminate any option that breaks a hard constraint.`
        : `${qv.winningRationale} Deciding principle: ${qv.decidingRule}`,
    followUpQuestion:
      input.stage === "hint"
        ? "Which specific requirement in the scenario immediately disqualifies at least two distractors?"
        : "If the business requirement shifted from minimal operational overhead to lowest possible raw compute cost, would any distractor become viable?",
    citedPrinciple: qv.decidingRule,
  };

  if (!masterKey) {
    return staticFallback;
  }

  try {
    const tutorModel = await resolveModelForRole(db, "tutor");
    const apiKey = await resolveProviderApiKey(db, tutorModel.provider, masterKey);
    const adapter = getProviderAdapter(tutorModel.provider, apiKey);

    const prompt = buildSocraticTutorPrompt({
      stem: qv.stem,
      options,
      correctOptionIds: correctIds,
      selectedOptionIds: input.selectedOptionIds,
      winningRationale: qv.winningRationale,
      decidingRule: qv.decidingRule,
      userReasoning: input.userReasoning,
      stage: input.stage,
    });

    const start = Date.now();
    const res = await adapter.generateStructured<{
      guidance: string;
      followUpQuestion: string;
      citedPrinciple: string;
    }>({
      modelId: tutorModel.modelId,
      instructions: prompt.instructions,
      input: prompt.input,
      schemaName: "socratic_tutor",
      schema: SOCRATIC_TUTOR_JSON_SCHEMA,
      timeoutMs: 25_000,
    });

    await recordLlmAudit(db, {
      provider: tutorModel.provider,
      modelId: tutorModel.modelId,
      stage: "tutor",
      usage: res.usage,
      status: "ok",
      elapsedMs: Date.now() - start,
    });

    return {
      source: "ai_tutor" as const,
      provider: tutorModel.provider,
      modelId: tutorModel.modelId,
      ...res.data,
    };
  } catch {
    return staticFallback;
  }
}

export async function getLearningAnalytics(db: PrismaClient) {
  await ensureSqlitePragmas(db);

  const [config, completedExams, studyAttempts, masteryRows] = await Promise.all([
    db.appConfig.findUnique({ where: { id: "default" } }),
    db.examSession.findMany({
      where: { status: { in: ["SUBMITTED", "TIMED_OUT"] }, useTestFixtures: false },
      include: { result: true },
      orderBy: { submittedAt: "desc" },
    }),
    db.studyAttempt.findMany({
      include: { questionVersion: true },
      orderBy: { createdAt: "asc" },
    }),
    db.learningMastery.findMany(),
  ]);

  // Separate unseen (first attempt per questionId) vs repeat attempts (Spec §14.2)
  const seenQuestionIds = new Set<string>();
  let unseenTotal = 0;
  let unseenCorrect = 0;
  let repeatTotal = 0;
  let repeatCorrect = 0;

  const domainStats: Record<
    DomainId,
    { total: number; correct: number; unseenTotal: number; unseenCorrect: number }
  > = {
    D1: { total: 0, correct: 0, unseenTotal: 0, unseenCorrect: 0 },
    D2: { total: 0, correct: 0, unseenTotal: 0, unseenCorrect: 0 },
    D3: { total: 0, correct: 0, unseenTotal: 0, unseenCorrect: 0 },
    D4: { total: 0, correct: 0, unseenTotal: 0, unseenCorrect: 0 },
  };

  const taskStats = new Map<
    string,
    { taskId: string; domainId: DomainId; total: number; correct: number }
  >();

  for (const att of studyAttempts) {
    const qId = att.questionVersion.questionId;
    const domainId = att.questionVersion.domainId as DomainId;
    const taskId = att.questionVersion.taskId;
    const isFirst = !seenQuestionIds.has(qId);
    seenQuestionIds.add(qId);

    if (isFirst) {
      unseenTotal += 1;
      if (att.isCorrect) unseenCorrect += 1;
    } else {
      repeatTotal += 1;
      if (att.isCorrect) repeatCorrect += 1;
    }

    if (DOMAIN_IDS.includes(domainId)) {
      domainStats[domainId].total += 1;
      if (att.isCorrect) domainStats[domainId].correct += 1;
      if (isFirst) {
        domainStats[domainId].unseenTotal += 1;
        if (att.isCorrect) domainStats[domainId].unseenCorrect += 1;
      }
    }

    const t = taskStats.get(taskId) ?? { taskId, domainId, total: 0, correct: 0 };
    t.total += 1;
    if (att.isCorrect) t.correct += 1;
    taskStats.set(taskId, t);
  }

  const pct = (c: number, t: number) => (t > 0 ? Math.round((c / t) * 1000) / 10 : 0);

  const weakestTasks = Array.from(taskStats.values())
    .map((t) => ({
      ...t,
      taskTitle: TASK_BY_ID[t.taskId]?.title ?? `Task ${t.taskId}`,
      accuracy: pct(t.correct, t.total),
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total)
    .slice(0, 3);

  const misconceptions = masteryRows
    .filter((m) => m.kind === "misconception")
    .map((m) => ({
      tag: m.key.replace("misconception:", ""),
      attempts: m.attempts,
      incorrect: m.attempts - m.correct,
      accuracy: pct(m.correct, m.attempts),
    }))
    .sort((a, b) => b.incorrect - a.incorrect)
    .slice(0, 8);

  const fullRealMocks = completedExams.filter(
    (s) => s.mode === "strict_full" && s.result !== null
  );

  let readinessStatus: "insufficient_data" | "emerging" | "developing" | "consistent" =
    "insufficient_data";
  let readinessMessage =
    "Insufficient unseen questions and full production mocks to estimate readiness. Complete unseen-heavy practice and full 65-question simulations first. Note: AWS's 720 passing score is a scaled score, not 72% raw.";

  if (fullRealMocks.length >= 3) {
    const recent3 = fullRealMocks.slice(0, 3);
    const avgRaw =
      recent3.reduce((s, e) => s + (e.result?.rawPercentAll ?? 0), 0) / recent3.length;
    if (avgRaw >= 80) {
      readinessStatus = "consistent";
      readinessMessage =
        "Meets self-imposed practice readiness rule (>=80% average across 3 recent full mocks). This is an unofficial indicator, never an AWS pass guarantee.";
    } else if (avgRaw >= 68) {
      readinessStatus = "developing";
      readinessMessage =
        "Developing consistency across full simulations. Drill weakest tasks via Guided Reasoning before sitting the exam.";
    } else {
      readinessStatus = "emerging";
      readinessMessage =
        "Emerging baseline across full mocks. Focus on requirement-driven reasoning and per-option trade-offs.";
    }
  }

  return {
    targetExamDate: config?.targetExamDate?.toISOString() ?? null,
    readiness: {
      status: readinessStatus,
      message: readinessMessage,
      fullProductionMocksCompleted: fullRealMocks.length,
    },
    noveltySplit: {
      unseenTotal,
      unseenCorrect,
      unseenPercent: pct(unseenCorrect, unseenTotal),
      repeatTotal,
      repeatCorrect,
      repeatPercent: pct(repeatCorrect, repeatTotal),
      noveltyRatio: pct(unseenTotal, unseenTotal + repeatTotal),
    },
    domainMastery: DOMAIN_IDS.map((id) => ({
      domainId: id,
      domainTitle: DOMAINS[id].title,
      weightPercent: DOMAINS[id].weightPercent,
      total: domainStats[id].total,
      correct: domainStats[id].correct,
      percent: pct(domainStats[id].correct, domainStats[id].total),
      unseenTotal: domainStats[id].unseenTotal,
      unseenPercent: pct(domainStats[id].unseenCorrect, domainStats[id].unseenTotal),
    })),
    weakestTasks,
    misconceptions,
  };
}
