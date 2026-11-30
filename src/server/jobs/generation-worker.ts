import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  DOMAIN_IDS,
  DOMAIN_TASKS,
  EXAM_GUIDE_METADATA,
  FULL_EXAM_QUOTAS,
  type DomainId,
} from "@/lib/exam/blueprint";
import { QuestionVersionContentSchema, type Difficulty, type QuestionType } from "@/lib/schemas/question";
import { ensureSqlitePragmas } from "@/server/db/client";
import { safeJsonParse } from "@/server/exam/serializers";
import { AppHttpError } from "@/server/http/errors";
import {
  approveQuestionVersion,
  createNewQuestionVersion,
  createQuestionDraft,
} from "@/server/questions/service";
import { getProviderAdapter } from "@/server/ai/registry";
import {
  recordLlmAudit,
  resolveModelForRole,
  resolveProviderApiKey,
} from "@/server/ai/service";
import {
  BLIND_REVIEW_JSON_SCHEMA,
  buildAuthorPrompt,
  buildBlindReviewPrompt,
  buildCompareReviewPrompt,
  buildRepairPrompt,
  buildRevisionPrompt,
  COMPARE_REVIEW_JSON_SCHEMA,
  GENERATED_QUESTION_JSON_SCHEMA,
  PROMPT_VERSION,
} from "@/server/ai/prompts/templates";
import { ProviderApiError, redactSecrets, type LlmProvider, type ProviderId } from "@/server/ai/types";

export const EnqueueGenerationJobSchema = z.object({
  idempotencyKey: z.string().min(4).max(120).optional(),
  count: z.number().int().min(1).max(700).default(5),
  domainId: z.enum(["ALL", "SHORTFALL", "D1", "D2", "D3", "D4"]).default("ALL"),
  /** When domainId === "SHORTFALL", calculates exact per-domain shortfalls for N full 65q exams (1..10). */
  targetExamCount: z.number().int().min(1).max(10).optional(),
  taskId: z.string().optional(),
  difficulty: z.enum(["mixed", "easy", "medium", "hard"]).default("mixed"),
  multiResponseRatio: z.number().min(0).max(1).default(0.2),
  generator: z
    .object({
      provider: z.enum(["openai", "gemini"]),
      modelId: z.string().min(1),
    })
    .optional(),
  enableIndependentReview: z.boolean().default(true),
  /**
   * Default enabled: when true AND Blind Independent Review achieves 100% agreement
   * with zero critical errors and valid citations, promotes directly to APPROVED with an explicit
   * AI cross-checked audit trail. Disagreements ALWAYS stay in HUMAN_REVIEW.
   */
  autoApproveChecked: z.boolean().default(true),
  /**
   * Default enabled: when blind reviewer agrees on the answer key but flags AWS factual/wording
   * issues in explanations, automatically runs 1 revision pass and re-verifies blindly.
   */
  autoReviseOnFeedback: z.boolean().default(true),
  /** Parallel items processed concurrently (default 5 for fast batches). */
  concurrency: z.number().int().min(1).max(10).default(5),
  /** Thinking/reasoning effort for the generator call (low = fastest, medium = balanced/accurate, high = deepest). */
  reasoningEffort: z.enum(["low", "medium", "high"]).default("medium"),
  reviewer: z
    .object({
      provider: z.enum(["openai", "gemini"]),
      modelId: z.string().min(1),
    })
    .optional(),
});

export type EnqueueGenerationJobInput = z.input<typeof EnqueueGenerationJobSchema>;
type ParsedGenerationJobInput = z.output<typeof EnqueueGenerationJobSchema>;

const GeneratedDraftOutputSchema = z.object({
  domainId: z.enum(["D1", "D2", "D3", "D4"]),
  taskId: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  type: z.enum(["single", "multiple"]),
  selectionCount: z.number().int().min(1).max(3),
  stem: z.string().min(20),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
        explanation: z.string().min(1),
      })
    )
    .min(4),
  correctOptionIds: z.array(z.string().min(1)).min(1),
  winningRationale: z.string().min(1),
  decidingRule: z.string().min(1),
  awsServices: z.array(z.string()).default([]),
  requirementTags: z.array(z.string()).default([]),
  misconceptionTags: z.array(z.string()).default([]),
  evidence: z
    .array(
      z.object({
        sourceTitle: z.string().min(1),
        url: z.string().url(),
        relevantFact: z.string().min(1),
      })
    )
    .default([]),
  requiresSourceVerification: z.boolean().default(true),
});

const BlindReviewSchema = z.object({
  proposedCorrectOptionIds: z.array(z.string()),
  confidence: z.enum(["high", "medium", "low"]),
  reasoningSummary: z.string(),
  ambiguityRisk: z.enum(["low", "medium", "high"]),
});

const CompareReviewSchema = z.object({
  agreement: z.boolean(),
  criticalErrors: z.array(z.string()),
  sourceConcerns: z.array(z.string()),
  ambiguityRisk: z.enum(["low", "medium", "high"]),
  recommendation: z.enum(["technically_checked", "needs_human_review", "reject"]),
  notes: z.string(),
});

async function planJobItems(
  db: PrismaClient,
  input: ParsedGenerationJobInput
): Promise<
  Array<{
    itemIndex: number;
    domainId: DomainId;
    taskId: string;
    difficulty: Difficulty;
    questionType: QuestionType;
  }>
> {
  const difficulties: Difficulty[] =
    input.difficulty === "mixed"
      ? ["easy", "medium", "medium", "hard"]
      : [input.difficulty];

  if (input.domainId === "SHORTFALL") {
    const targetExams = input.targetExamCount ?? 1;
    const approvedRows = await db.questionVersion.findMany({
      where: {
        status: "APPROVED",
        isTestFixture: false,
      },
      select: { questionId: true, domainId: true },
    });

    const seenQuestions = new Set<string>();
    const currentByDomain: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };
    for (const r of approvedRows) {
      if (seenQuestions.has(r.questionId)) continue;
      seenQuestions.add(r.questionId);
      const d = r.domainId as DomainId;
      if (d in currentByDomain) currentByDomain[d] += 1;
    }

    const remaining: Record<DomainId, number> = {
      D1: Math.max(0, FULL_EXAM_QUOTAS.D1.total * targetExams - currentByDomain.D1),
      D2: Math.max(0, FULL_EXAM_QUOTAS.D2.total * targetExams - currentByDomain.D2),
      D3: Math.max(0, FULL_EXAM_QUOTAS.D3.total * targetExams - currentByDomain.D3),
      D4: Math.max(0, FULL_EXAM_QUOTAS.D4.total * targetExams - currentByDomain.D4),
    };

    const totalShortfall = remaining.D1 + remaining.D2 + remaining.D3 + remaining.D4;
    if (totalShortfall === 0) {
      throw new AppHttpError(
        400,
        "BANK_TARGET_ALREADY_MET",
        `Your approved bank already meets or exceeds the quota for ${targetExams} full 65-question exam(s).`
      );
    }

    // Interleave domains in proportion so partial progress is always exam-balanced
    const domainSequence: DomainId[] = [];
    const perDomainCounter: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };
    while (domainSequence.length < totalShortfall) {
      let added = false;
      for (const d of DOMAIN_IDS) {
        if (remaining[d] > 0) {
          domainSequence.push(d);
          remaining[d] -= 1;
          added = true;
        }
      }
      if (!added) break;
    }

    const multiInterval =
      input.multiResponseRatio > 0 ? Math.max(2, Math.round(1 / input.multiResponseRatio)) : 0;

    return domainSequence.map((domainId, i) => {
      const tasks = DOMAIN_TASKS.filter((t) => t.domainId === domainId);
      const taskPos = perDomainCounter[domainId]++;
      const chosenTask = tasks[taskPos % tasks.length]!.taskId;
      const difficulty = difficulties[i % difficulties.length]!;
      const questionType: QuestionType =
        multiInterval > 0 && i % multiInterval === 0 ? "multiple" : "single";
      return {
        itemIndex: i,
        domainId,
        taskId: chosenTask,
        difficulty,
        questionType,
      };
    });
  }

  const domains: DomainId[] =
    input.domainId === "ALL" ? ["D1", "D2", "D3", "D4"] : [input.domainId];

  const multiCount = Math.round(input.count * input.multiResponseRatio);
  const plan = [];

  for (let i = 0; i < input.count; i += 1) {
    const domainId = domains[i % domains.length]!;
    const tasks = DOMAIN_TASKS.filter((t) => t.domainId === domainId);
    const chosenTask =
      input.taskId && tasks.some((t) => t.taskId === input.taskId)
        ? input.taskId
        : tasks[Math.floor(i / domains.length) % tasks.length]!.taskId;
    const difficulty = difficulties[i % difficulties.length]!;
    const questionType: QuestionType = i < multiCount ? "multiple" : "single";

    plan.push({
      itemIndex: i,
      domainId,
      taskId: chosenTask,
      difficulty,
      questionType,
    });
  }

  return plan;
}

export async function enqueueGenerationJob(
  db: PrismaClient,
  rawInput: EnqueueGenerationJobInput
) {
  await ensureSqlitePragmas(db);
  const input = EnqueueGenerationJobSchema.parse(rawInput);

  // Validate models are resolved & supported BEFORE enqueueing a batch (Spec §17.2)
  const resolvedGen = await resolveModelForRole(db, "generator", input.generator);
  let resolvedRev: { provider: ProviderId; modelId: string } | null = null;
  let sameProviderWarning: string | null = null;

  if (input.enableIndependentReview) {
    try {
      resolvedRev = await resolveModelForRole(db, "reviewer", input.reviewer);
      if (resolvedRev.provider === resolvedGen.provider) {
        sameProviderWarning =
          "Generator and Reviewer use the same provider — common-mode model errors are more likely than cross-provider review.";
      }
    } catch {
      // Fallback to manual-only review if reviewer isn't configured
      resolvedRev = null;
    }
  }

  const idempotencyKey =
    input.idempotencyKey ?? `gen-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;

  const existing = await db.generationJob.findUnique({
    where: { idempotencyKey },
  });
  if (existing) {
    return getGenerationJobDetail(db, existing.id);
  }

  const plannedItems = await planJobItems(db, input);

  const job = await db.$transaction(async (tx) => {
    const created = await tx.generationJob.create({
      data: {
        idempotencyKey,
        status: "QUEUED",
        requestedCount: plannedItems.length,
        configJson: JSON.stringify({
          ...input,
          count: plannedItems.length,
          resolvedGenerator: resolvedGen,
          resolvedReviewer: resolvedRev,
          sameProviderWarning,
          promptVersion: PROMPT_VERSION,
        }),
      },
    });

    await tx.generationJobItem.createMany({
      data: plannedItems.map((item) => ({
        jobId: created.id,
        itemIndex: item.itemIndex,
        domainId: item.domainId,
        taskId: item.taskId,
        difficulty: item.difficulty,
        questionType: item.questionType,
        status: "PENDING",
      })),
    });

    return created;
  });

  return getGenerationJobDetail(db, job.id);
}

function setsEqual(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const x of sa) {
    if (!sb.has(x)) return false;
  }
  return true;
}

const globalForJobs = globalThis as unknown as {
  __awsExamActiveGenerationJobs?: Set<string>;
};
const activeGenerationJobs =
  globalForJobs.__awsExamActiveGenerationJobs ?? new Set<string>();
globalForJobs.__awsExamActiveGenerationJobs = activeGenerationJobs;

const GENERATE_TIMEOUT_MS = 120_000;
const REVIEW_TIMEOUT_MS = 90_000;
const JOB_LEASE_MS = 240_000;

const SCENARIO_ANGLES = [
  "global fintech payments & compliance platform",
  "healthcare diagnostics & imaging data pipeline",
  "high-traffic e-commerce flash-sale storefront",
  "IoT logistics fleet telemetry & tracking platform",
  "media streaming & video transcoding workflow",
  "multi-tenant B2B SaaS analytics platform",
  "hybrid enterprise ERP & on-premises migration",
  "gaming leaderboard & real-time multiplayer backend",
  "automated retail inventory & warehouse fulfillment",
  "regulated insurance claims & document processing",
];

export function isGenerationJobActiveInProcess(jobId: string): boolean {
  return activeGenerationJobs.has(jobId);
}

/**
 * Reconciles any GenerationJob rows left in RUNNING after a server restart, hot reload,
 * or expired lease (where no in-process worker currently holds the job).
 */
export async function reconcileStaleGenerationJobs(db: PrismaClient): Promise<number> {
  await ensureSqlitePragmas(db);
  const now = new Date();
  const runningJobs = await db.generationJob.findMany({
    where: { status: "RUNNING" },
    select: { id: true, leaseUntil: true, cancelRequested: true },
  });

  let reconciled = 0;
  for (const job of runningJobs) {
    if (activeGenerationJobs.has(job.id)) continue;
    const leaseExpired = !job.leaseUntil || job.leaseUntil <= now;
    if (!leaseExpired) continue;

    if (job.cancelRequested) {
      await db.$transaction([
        db.generationJobItem.updateMany({
          where: { jobId: job.id, status: "PENDING" },
          data: { status: "CANCELLED" },
        }),
        db.generationJob.update({
          where: { id: job.id },
          data: {
            status: "CANCELLED",
            finishedAt: now,
            leaseUntil: null,
          },
        }),
      ]);
    } else {
      await db.generationJob.update({
        where: { id: job.id },
        data: {
          status: "PAUSED",
          leaseUntil: null,
          errorMessage:
            "Worker interrupted before completing all items (server restart or timeout). Resume or cancel.",
        },
      });
    }
    reconciled += 1;
  }

  return reconciled;
}

async function runBlindReviewForVersion(args: {
  db: PrismaClient;
  questionId: string;
  versionId: string;
  draft: z.infer<typeof GeneratedDraftOutputSchema>;
  revAdapter: LlmProvider;
  reviewer: { provider: ProviderId; modelId: string };
  generator: { provider: ProviderId; modelId: string };
  autoApproveChecked: boolean;
  jobId?: string;
}): Promise<{
  fullAgreement: boolean;
  blindMatchesAuthor: boolean;
  criticalErrors: string[];
  sourceConcerns: string[];
  notes: string;
  approved: boolean;
}> {
  const { db, questionId, versionId, draft, revAdapter, reviewer, generator, jobId } = args;

  // Stage 1: Blind solve (NO author answer or explanation sent!)
  const blindPrompt = buildBlindReviewPrompt({
    stem: draft.stem,
    type: draft.type,
    selectionCount: draft.selectionCount,
    options: draft.options.map((o) => ({ id: o.id, text: o.text })),
  });
  const blindStart = Date.now();
  const blindRes = await revAdapter.generateStructured<unknown>({
    modelId: reviewer.modelId,
    instructions: blindPrompt.instructions,
    input: blindPrompt.input,
    schemaName: "independent_review_blind",
    schema: BLIND_REVIEW_JSON_SCHEMA,
    timeoutMs: REVIEW_TIMEOUT_MS,
    jobId,
  });
  await recordLlmAudit(db, {
    jobId,
    provider: reviewer.provider,
    modelId: reviewer.modelId,
    stage: "review_blind",
    usage: blindRes.usage,
    status: "ok",
    elapsedMs: Date.now() - blindStart,
  });

  const blindParsed = BlindReviewSchema.parse(blindRes.data);
  const blindMatchesAuthor = setsEqual(
    blindParsed.proposedCorrectOptionIds,
    draft.correctOptionIds
  );

  // Stage 2: Compare against author key & critique explanations
  const comparePrompt = buildCompareReviewPrompt({
    stem: draft.stem,
    options: draft.options,
    authorCorrectIds: draft.correctOptionIds,
    authorWinningRationale: draft.winningRationale,
    blindProposedIds: blindParsed.proposedCorrectOptionIds,
    blindReasoning: blindParsed.reasoningSummary,
  });
  const compareStart = Date.now();
  const compareRes = await revAdapter.generateStructured<unknown>({
    modelId: reviewer.modelId,
    instructions: comparePrompt.instructions,
    input: comparePrompt.input,
    schemaName: "independent_review_compare",
    schema: COMPARE_REVIEW_JSON_SCHEMA,
    timeoutMs: REVIEW_TIMEOUT_MS,
    jobId,
  });
  await recordLlmAudit(db, {
    jobId,
    provider: reviewer.provider,
    modelId: reviewer.modelId,
    stage: "review_compare",
    usage: compareRes.usage,
    status: "ok",
    elapsedMs: Date.now() - compareStart,
  });

  const compareParsed = CompareReviewSchema.parse(compareRes.data);
  const fullAgreement =
    blindMatchesAuthor &&
    compareParsed.agreement &&
    compareParsed.criticalErrors.length === 0 &&
    compareParsed.recommendation === "technically_checked";

  const nextStatus = fullAgreement ? "TECHNICALLY_CHECKED" : "HUMAN_REVIEW";
  const reviewDecision = fullAgreement ? "approved" : "escalated";

  await db.$transaction([
    db.questionVersion.update({
      where: { id: versionId },
      data: { status: nextStatus, reviewedAt: new Date() },
    }),
    db.questionReview.create({
      data: {
        questionVersionId: versionId,
        reviewerKind: "ai",
        reviewerProvider: reviewer.provider,
        reviewerModel: reviewer.modelId,
        decision: reviewDecision,
        notes: compareParsed.notes,
        rubricResultsJson: JSON.stringify({
          blindProposedCorrectOptionIds: blindParsed.proposedCorrectOptionIds,
          blindMatchesAuthor,
          confidence: blindParsed.confidence,
          ambiguityRisk: compareParsed.ambiguityRisk,
          recommendation: compareParsed.recommendation,
        }),
        discrepanciesJson: JSON.stringify([
          ...compareParsed.criticalErrors,
          ...compareParsed.sourceConcerns,
          ...(blindMatchesAuthor
            ? []
            : [
                `Blind reviewer selected ${JSON.stringify(blindParsed.proposedCorrectOptionIds)} vs author ${JSON.stringify(draft.correctOptionIds)}`,
              ]),
        ]),
      },
    }),
  ]);

  let approved = false;
  if (fullAgreement && args.autoApproveChecked) {
    try {
      await approveQuestionVersion(db, questionId, {
        versionId,
        rationale: `Auto-approved after blind independent review agreement (${generator.provider}/${generator.modelId} authored, ${reviewer.provider}/${reviewer.modelId} blind-verified; not individually human-audited).`,
      });
      approved = true;
    } catch {
      // If evidence or quality gate fails, keep safely in TECHNICALLY_CHECKED
    }
  }

  return {
    fullAgreement,
    blindMatchesAuthor,
    criticalErrors: compareParsed.criticalErrors,
    sourceConcerns: compareParsed.sourceConcerns,
    notes: compareParsed.notes,
    approved,
  };
}

/**
 * Durable resumable job runner (Spec §6.6 & §17.2).
 * Only processes PENDING items, respects cancellation/deletion between items, retries schema errors cleanly,
 * recovers cleanly from unexpected exceptions, and only auto-approves when enabled AND blind review reaches 100% agreement.
 */
export async function processGenerationJob(
  db: PrismaClient,
  jobId: string,
  masterKey: Buffer
) {
  await ensureSqlitePragmas(db);

  const job = await db.generationJob.findUnique({
    where: { id: jobId },
    include: { items: { orderBy: { itemIndex: "asc" } } },
  });
  if (!job) {
    throw new AppHttpError(404, "JOB_NOT_FOUND", "Generation job not found.");
  }
  if (job.status === "COMPLETED" || job.status === "CANCELLED") {
    return getGenerationJobDetail(db, jobId);
  }
  if (activeGenerationJobs.has(jobId)) {
    return getGenerationJobDetail(db, jobId);
  }

  activeGenerationJobs.add(jobId);

  try {
    const config = safeJsonParse<{
      resolvedGenerator: { provider: ProviderId; modelId: string };
      resolvedReviewer: { provider: ProviderId; modelId: string } | null;
      enableIndependentReview: boolean;
      autoApproveChecked?: boolean;
      autoReviseOnFeedback?: boolean;
      concurrency?: number;
      reasoningEffort?: "low" | "medium" | "high";
    }>(job.configJson, {
      resolvedGenerator: { provider: "openai", modelId: "" },
      resolvedReviewer: null,
      enableIndependentReview: false,
      autoApproveChecked: false,
      autoReviseOnFeedback: true,
      concurrency: 5,
      reasoningEffort: "medium",
    });

    const effectiveConcurrency = Math.max(1, Math.min(10, config.concurrency ?? 5));
    const generatorReasoningEffort = config.reasoningEffort ?? "medium";
    const autoReviseOnFeedback = config.autoReviseOnFeedback !== false;

    const genApiKey = await resolveProviderApiKey(
      db,
      config.resolvedGenerator.provider,
      masterKey
    );
    const genAdapter = getProviderAdapter(config.resolvedGenerator.provider, genApiKey);

    let revAdapter = null;
    if (config.enableIndependentReview && config.resolvedReviewer) {
      const revApiKey = await resolveProviderApiKey(
        db,
        config.resolvedReviewer.provider,
        masterKey
      );
      revAdapter = getProviderAdapter(config.resolvedReviewer.provider, revApiKey);
    }

    await db.generationJob.update({
      where: { id: jobId },
      data: {
        status: "RUNNING",
        startedAt: job.startedAt ?? new Date(),
        finishedAt: null,
        errorMessage: null,
        attempts: { increment: 1 },
        leaseUntil: new Date(Date.now() + JOB_LEASE_MS),
      },
    });

    const existingStems = (
      await db.questionVersion.findMany({
        where: { isTestFixture: false },
        select: { stem: true },
        take: 30,
        orderBy: { createdAt: "desc" },
      })
    ).map((v) => v.stem.slice(0, 120));

    const pendingItems = job.items.filter((i) => i.status === "PENDING");
    let nextCursor = 0;
    let jobDeleted = false;
    let jobCancelled = false;

    const processSingleItem = async (item: (typeof job.items)[number]) => {
      if (jobDeleted || jobCancelled) return;

      // Check durable cancellation or deletion before starting item (Spec §6.6)
      const freshJob = await db.generationJob.findUnique({
        where: { id: jobId },
        select: { cancelRequested: true },
      });
      if (!freshJob) {
        jobDeleted = true;
        return;
      }
      if (freshJob.cancelRequested) {
        jobCancelled = true;
        return;
      }

      // Refresh lease
      await db.generationJob.update({
        where: { id: jobId },
        data: { leaseUntil: new Date(Date.now() + JOB_LEASE_MS) },
      });

      const nCorrect = item.questionType === "multiple" ? 2 : 1;
      const scenarioAngle = SCENARIO_ANGLES[item.itemIndex % SCENARIO_ANGLES.length];
      const prompt = buildAuthorPrompt({
        domainId: item.domainId as DomainId,
        taskId: item.taskId,
        difficulty: item.difficulty as Difficulty,
        questionType: item.questionType as QuestionType,
        nCorrect,
        existingFingerprints: existingStems.slice(0, 12),
        verifiedSourceFacts: [],
        scenarioAngle,
      });

      let validDraft: z.infer<typeof GeneratedDraftOutputSchema> | null = null;
      let lastErrorCode = "UNKNOWN";
      let lastErrorMessage = "Generation failed.";

      // Bounded attempt + 1 structured repair retry for malformed JSON/schema (Spec §6.6 & §17.2)
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const callStart = Date.now();
        try {
          const res = await genAdapter.generateStructured<unknown>({
            modelId: config.resolvedGenerator.modelId,
            instructions: prompt.instructions,
            input: prompt.input,
            schemaName: "saa_c03_draft_question",
            schema: GENERATED_QUESTION_JSON_SCHEMA,
            timeoutMs: GENERATE_TIMEOUT_MS,
            jobId,
            reasoningEffort: generatorReasoningEffort,
          });

          await recordLlmAudit(db, {
            jobId,
            provider: config.resolvedGenerator.provider,
            modelId: config.resolvedGenerator.modelId,
            stage: attempt === 1 ? "generate" : "repair",
            usage: res.usage,
            status: "ok",
            elapsedMs: Date.now() - callStart,
            requestId: res.requestId,
          });

          const parsedDraft = GeneratedDraftOutputSchema.safeParse(res.data);
          const contentCheck = parsedDraft.success
            ? QuestionVersionContentSchema.safeParse({
                examCode: EXAM_GUIDE_METADATA.examCode,
                guideRevision: EXAM_GUIDE_METADATA.guideRevision,
                ...parsedDraft.data,
              })
            : null;

          if (parsedDraft.success && contentCheck?.success) {
            validDraft = parsedDraft.data;
            break;
          }

          const validationErrors = parsedDraft.success
            ? contentCheck!.error!.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
            : parsedDraft.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);

          lastErrorCode = "SCHEMA_INVALID";
          lastErrorMessage = validationErrors.join("; ");

          // Try repair call if attempt 1 returned malformed schema
          if (attempt === 1) {
            const repairPrompt = buildRepairPrompt({
              brokenPayload: res.data,
              validationErrors,
            });
            const repairStart = Date.now();
            try {
              const repaired = await genAdapter.generateStructured<unknown>({
                modelId: config.resolvedGenerator.modelId,
                instructions: repairPrompt.instructions,
                input: repairPrompt.input,
                schemaName: "saa_c03_draft_question",
                schema: GENERATED_QUESTION_JSON_SCHEMA,
                timeoutMs: GENERATE_TIMEOUT_MS,
                jobId,
                reasoningEffort: generatorReasoningEffort,
              });
              await recordLlmAudit(db, {
                jobId,
                provider: config.resolvedGenerator.provider,
                modelId: config.resolvedGenerator.modelId,
                stage: "repair",
                usage: repaired.usage,
                status: "ok",
                elapsedMs: Date.now() - repairStart,
                requestId: repaired.requestId,
              });
              const repairedDraft = GeneratedDraftOutputSchema.safeParse(repaired.data);
              const repairedContent = repairedDraft.success
                ? QuestionVersionContentSchema.safeParse({
                    examCode: EXAM_GUIDE_METADATA.examCode,
                    guideRevision: EXAM_GUIDE_METADATA.guideRevision,
                    ...repairedDraft.data,
                  })
                : null;
              if (repairedDraft.success && repairedContent?.success) {
                validDraft = repairedDraft.data;
                break;
              }
            } catch {
              // Fall through to failure recording
            }
            break;
          }
        } catch (err) {
          const mapped =
            err instanceof ProviderApiError
              ? err
              : new ProviderApiError({
                  code: "UNKNOWN",
                  userGuidance: redactSecrets(err instanceof Error ? err.message : "Failed"),
                  sanitizedDetail: "generateStructured error",
                  retryable: false,
                });
          lastErrorCode = mapped.code;
          lastErrorMessage = mapped.userGuidance;

          await recordLlmAudit(db, {
            jobId,
            provider: config.resolvedGenerator.provider,
            modelId: config.resolvedGenerator.modelId,
            stage: "generate",
            status: "error",
            errorCode: mapped.code,
            elapsedMs: Date.now() - callStart,
          });

          if (!mapped.retryable) break;
        }
      }

      // Re-check job existence in case Clear Queue was invoked while waiting on provider
      const stillExists = await db.generationJob.findUnique({
        where: { id: jobId },
        select: { id: true },
      });
      if (!stillExists) {
        jobDeleted = true;
        return;
      }

      if (!validDraft) {
        await db.generationJobItem.update({
          where: { id: item.id },
          data: {
            status: "FAILED",
            attempts: { increment: 1 },
            errorCode: lastErrorCode,
            errorMessage: redactSecrets(lastErrorMessage),
          },
        });
        await db.generationJob.update({
          where: { id: jobId },
          data: { failedCount: { increment: 1 } },
        });
        return;
      }

      // Persist validated draft
      const createdDetail = await createQuestionDraft(db, {
        content: {
          examCode: EXAM_GUIDE_METADATA.examCode,
          guideRevision: EXAM_GUIDE_METADATA.guideRevision,
          domainId: validDraft.domainId,
          taskId: validDraft.taskId,
          topics: [validDraft.taskId],
          awsServices: validDraft.awsServices,
          requirementTags: validDraft.requirementTags,
          misconceptionTags: validDraft.misconceptionTags,
          difficulty: validDraft.difficulty,
          type: validDraft.type,
          stem: validDraft.stem,
          selectionCount: validDraft.selectionCount,
          options: validDraft.options,
          correctOptionIds: validDraft.correctOptionIds,
          winningRationale: validDraft.winningRationale,
          decidingRule: validDraft.decidingRule,
          allowOptionShuffle: true,
        },
        evidences: validDraft.evidence.map((e) => ({
          sourceTitle: e.sourceTitle,
          url: e.url,
          relevantFact: e.relevantFact,
          verificationStatus: "unverified" as const,
        })),
        authoredBy: {
          kind: "ai",
          provider: config.resolvedGenerator.provider,
          model: config.resolvedGenerator.modelId,
        },
        promptVersion: PROMPT_VERSION,
        initialStatus: "SCHEMA_VALID",
      });

      const latestVersion = createdDetail.versions[0]!;
      existingStems.unshift(validDraft.stem.slice(0, 120));

      let checked = false;

      // Two-stage BLIND Independent Review + optional 1-pass reviewer-guided revision (Spec §12.3 & §17.2)
      if (revAdapter && config.resolvedReviewer) {
        try {
          // Refresh lease before review stage
          await db.generationJob.update({
            where: { id: jobId },
            data: { leaseUntil: new Date(Date.now() + JOB_LEASE_MS) },
          });

          const reviewResult = await runBlindReviewForVersion({
            db,
            questionId: createdDetail.id,
            versionId: latestVersion.id,
            draft: validDraft,
            revAdapter,
            reviewer: config.resolvedReviewer,
            generator: config.resolvedGenerator,
            autoApproveChecked: Boolean(config.autoApproveChecked),
            jobId,
          });

          checked = reviewResult.fullAgreement;

          // If the blind reviewer AGREED with the answer key but caught AWS factual/wording
          // refinements in explanations, run 1 targeted AI revision pass and re-verify blindly.
          if (
            !reviewResult.fullAgreement &&
            reviewResult.blindMatchesAuthor &&
            autoReviseOnFeedback
          ) {
            try {
              const revPrompt = buildRevisionPrompt({
                draft: validDraft,
                criticalErrors: reviewResult.criticalErrors,
                sourceConcerns: reviewResult.sourceConcerns,
                reviewerNotes: reviewResult.notes,
              });
              const reviseStart = Date.now();
              const revisedRes = await genAdapter.generateStructured<unknown>({
                modelId: config.resolvedGenerator.modelId,
                instructions: revPrompt.instructions,
                input: revPrompt.input,
                schemaName: "saa_c03_draft_question",
                schema: GENERATED_QUESTION_JSON_SCHEMA,
                timeoutMs: GENERATE_TIMEOUT_MS,
                jobId,
                reasoningEffort: generatorReasoningEffort,
              });
              await recordLlmAudit(db, {
                jobId,
                provider: config.resolvedGenerator.provider,
                modelId: config.resolvedGenerator.modelId,
                stage: "repair",
                usage: revisedRes.usage,
                status: "ok",
                elapsedMs: Date.now() - reviseStart,
                requestId: revisedRes.requestId,
              });

              const revisedDraftParsed = GeneratedDraftOutputSchema.safeParse(revisedRes.data);
              const revisedContentCheck = revisedDraftParsed.success
                ? QuestionVersionContentSchema.safeParse({
                    examCode: EXAM_GUIDE_METADATA.examCode,
                    guideRevision: EXAM_GUIDE_METADATA.guideRevision,
                    ...revisedDraftParsed.data,
                  })
                : null;

              if (revisedDraftParsed.success && revisedContentCheck?.success) {
                const revisedDraft = revisedDraftParsed.data;
                const v2Detail = await createNewQuestionVersion(db, createdDetail.id, {
                  content: {
                    examCode: EXAM_GUIDE_METADATA.examCode,
                    guideRevision: EXAM_GUIDE_METADATA.guideRevision,
                    domainId: revisedDraft.domainId,
                    taskId: revisedDraft.taskId,
                    topics: [revisedDraft.taskId],
                    awsServices: revisedDraft.awsServices,
                    requirementTags: revisedDraft.requirementTags,
                    misconceptionTags: revisedDraft.misconceptionTags,
                    difficulty: revisedDraft.difficulty,
                    type: revisedDraft.type,
                    stem: revisedDraft.stem,
                    selectionCount: revisedDraft.selectionCount,
                    options: revisedDraft.options,
                    correctOptionIds: revisedDraft.correctOptionIds,
                    winningRationale: revisedDraft.winningRationale,
                    decidingRule: revisedDraft.decidingRule,
                    allowOptionShuffle: true,
                  },
                  evidences: revisedDraft.evidence.map((e) => ({
                    sourceTitle: e.sourceTitle,
                    url: e.url,
                    relevantFact: e.relevantFact,
                    verificationStatus: "unverified" as const,
                  })),
                  notes: `AI auto-revision addressing blind reviewer feedback (${config.resolvedGenerator.provider}/${config.resolvedGenerator.modelId}).`,
                });
                const v2Version = v2Detail.versions[0]!;

                const v2Review = await runBlindReviewForVersion({
                  db,
                  questionId: createdDetail.id,
                  versionId: v2Version.id,
                  draft: revisedDraft,
                  revAdapter,
                  reviewer: config.resolvedReviewer,
                  generator: config.resolvedGenerator,
                  autoApproveChecked: Boolean(config.autoApproveChecked),
                  jobId,
                });

                checked = v2Review.fullAgreement;
              }
            } catch {
              // Keep v1 safely in HUMAN_REVIEW if revision pass fails
            }
          }
        } catch {
          // Reviewer failure escalates safely to HUMAN_REVIEW without losing draft
          await db.questionVersion.update({
            where: { id: latestVersion.id },
            data: { status: "HUMAN_REVIEW" },
          });
        }
      }

      // Check job still exists before updating item/job counters
      const stillAlive = await db.generationJob.findUnique({
        where: { id: jobId },
        select: { id: true },
      });
      if (!stillAlive) {
        jobDeleted = true;
        return;
      }

      await db.generationJobItem.update({
        where: { id: item.id },
        data: {
          status: checked ? "CHECKED" : "VALID",
          attempts: { increment: 1 },
          draftQuestionId: createdDetail.id,
          sanitizedResultJson: JSON.stringify({
            questionId: createdDetail.id,
            domainId: validDraft.domainId,
            taskId: validDraft.taskId,
            checked,
          }),
        },
      });

      await db.generationJob.update({
        where: { id: jobId },
        data: {
          generatedCount: { increment: 1 },
          validCount: { increment: 1 },
          ...(checked ? { checkedCount: { increment: 1 } } : {}),
        },
      });
    };

    const workerCount = Math.min(effectiveConcurrency, pendingItems.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!jobDeleted && !jobCancelled) {
        const idx = nextCursor;
        nextCursor += 1;
        const nextItem = pendingItems[idx];
        if (!nextItem) break;
        await processSingleItem(nextItem);
      }
    });

    await Promise.all(workers);

    if (jobDeleted) {
      return null;
    }

    // Finalize job status cleanly
    const stillExistsAtEnd = await db.generationJob.findUnique({
      where: { id: jobId },
      select: { id: true, cancelRequested: true },
    });
    if (!stillExistsAtEnd) {
      return null;
    }

    if (jobCancelled || stillExistsAtEnd.cancelRequested) {
      await db.generationJobItem.updateMany({
        where: { jobId, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      await db.generationJob.update({
        where: { id: jobId },
        data: { status: "CANCELLED", finishedAt: new Date(), leaseUntil: null },
      });
      return getGenerationJobDetail(db, jobId);
    }

    const finalItems = await db.generationJobItem.findMany({ where: { jobId } });
    const failed = finalItems.filter((i) => i.status === "FAILED").length;
    const succeeded = finalItems.filter(
      (i) => i.status === "VALID" || i.status === "CHECKED"
    ).length;

    const finalStatus =
      succeeded === finalItems.length
        ? "COMPLETED"
        : succeeded > 0
          ? "PARTIAL"
          : "FAILED";

    await db.generationJob.update({
      where: { id: jobId },
      data: {
        status: finalStatus,
        failedCount: failed,
        finishedAt: new Date(),
        leaseUntil: null,
      },
    });

    return getGenerationJobDetail(db, jobId);
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : "Unexpected worker error."
    );
    const existingAfterErr = await db.generationJob.findUnique({
      where: { id: jobId },
      include: { items: true },
    });
    if (existingAfterErr) {
      const succeeded = existingAfterErr.items.filter(
        (i) => i.status === "VALID" || i.status === "CHECKED"
      ).length;
      await db.generationJob.update({
        where: { id: jobId },
        data: {
          status: succeeded > 0 ? "PARTIAL" : "FAILED",
          errorMessage: safeMsg,
          finishedAt: new Date(),
          leaseUntil: null,
        },
      });
    }
    throw err;
  } finally {
    activeGenerationJobs.delete(jobId);
  }
}

export async function cancelGenerationJob(db: PrismaClient, jobId: string) {
  await ensureSqlitePragmas(db);
  const existing = await db.generationJob.findUnique({ where: { id: jobId } });
  if (!existing) {
    throw new AppHttpError(404, "JOB_NOT_FOUND", "Generation job not found.");
  }

  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    return getGenerationJobDetail(db, jobId);
  }

  const canCancelImmediately =
    existing.status !== "RUNNING" || !activeGenerationJobs.has(jobId);

  await db.$transaction([
    db.generationJob.update({
      where: { id: jobId },
      data: {
        cancelRequested: true,
        ...(canCancelImmediately
          ? { status: "CANCELLED", finishedAt: new Date(), leaseUntil: null }
          : {}),
      },
    }),
    ...(canCancelImmediately
      ? [
          db.generationJobItem.updateMany({
            where: { jobId, status: "PENDING" },
            data: { status: "CANCELLED" },
          }),
        ]
      : []),
  ]);

  return getGenerationJobDetail(db, jobId);
}

/**
 * Clears all jobs from the Durable Generation Jobs queue.
 * Preserves all already-generated Question drafts/approved items and LlmCallAudit token history.
 */
export async function clearGenerationJobs(db: PrismaClient): Promise<{ deletedCount: number }> {
  await ensureSqlitePragmas(db);
  // Signal any in-flight workers to stop gracefully first
  await db.generationJob.updateMany({
    where: { status: { in: ["QUEUED", "RUNNING"] } },
    data: { cancelRequested: true },
  });
  const deleted = await db.generationJob.deleteMany({});
  return { deletedCount: deleted.count };
}

export async function getGenerationJobDetail(db: PrismaClient, jobId: string) {
  await ensureSqlitePragmas(db);
  await reconcileStaleGenerationJobs(db);
  const job = await db.generationJob.findUnique({
    where: { id: jobId },
    include: {
      items: { orderBy: { itemIndex: "asc" } },
      audits: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!job) {
    throw new AppHttpError(404, "JOB_NOT_FOUND", "Generation job not found.");
  }

  return {
    id: job.id,
    idempotencyKey: job.idempotencyKey,
    status: job.status,
    requestedCount: job.requestedCount,
    generatedCount: job.generatedCount,
    validCount: job.validCount,
    checkedCount: job.checkedCount,
    failedCount: job.failedCount,
    pendingCount: job.items.filter((i) => i.status === "PENDING").length,
    attempts: job.attempts,
    cancelRequested: job.cancelRequested,
    config: safeJsonParse<Record<string, unknown>>(job.configJson, {}),
    errorMessage: job.errorMessage,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
    items: job.items.map((i) => ({
      id: i.id,
      itemIndex: i.itemIndex,
      domainId: i.domainId,
      taskId: i.taskId,
      difficulty: i.difficulty,
      questionType: i.questionType,
      status: i.status,
      errorCode: i.errorCode,
      errorMessage: i.errorMessage,
      draftQuestionId: i.draftQuestionId,
      attempts: i.attempts,
    })),
    totalInputTokens: job.audits.reduce((s, a) => s + (a.inputTokens ?? 0), 0),
    totalOutputTokens: job.audits.reduce((s, a) => s + (a.outputTokens ?? 0), 0),
  };
}

export async function listGenerationJobs(db: PrismaClient) {
  await ensureSqlitePragmas(db);
  await reconcileStaleGenerationJobs(db);
  const jobs = await db.generationJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    include: {
      items: { select: { status: true } },
    },
  });
  return jobs.map((j) => ({
    id: j.id,
    status: j.status,
    requestedCount: j.requestedCount,
    generatedCount: j.generatedCount,
    validCount: j.validCount,
    checkedCount: j.checkedCount,
    failedCount: j.failedCount,
    pendingCount: j.items.filter((i) => i.status === "PENDING").length,
    cancelRequested: j.cancelRequested,
    errorMessage: j.errorMessage,
    config: safeJsonParse<Record<string, unknown>>(j.configJson, {}),
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
  }));
}

/**
 * Uses the configured Generator + Independent Reviewer to automatically revise and blindly
 * re-verify existing HUMAN_REVIEW drafts (and approve TECHNICALLY_CHECKED items) in parallel.
 */
export async function aiFixHumanReviewQueue(
  db: PrismaClient,
  masterKey: Buffer,
  opts?: { concurrency?: number; reasoningEffort?: "low" | "medium" | "high" }
): Promise<{
  processedCount: number;
  approvedCount: number;
  stillNeedsReviewCount: number;
  approvedQuestionIds: string[];
}> {
  await ensureSqlitePragmas(db);

  const resolvedGen = await resolveModelForRole(db, "generator");
  const resolvedRev = await resolveModelForRole(db, "reviewer");
  const genApiKey = await resolveProviderApiKey(db, resolvedGen.provider, masterKey);
  const revApiKey = await resolveProviderApiKey(db, resolvedRev.provider, masterKey);
  const genAdapter = getProviderAdapter(resolvedGen.provider, genApiKey);
  const revAdapter = getProviderAdapter(resolvedRev.provider, revApiKey);

  const questions = await db.question.findMany({
    where: { isTestFixture: false },
    include: {
      versions: {
        orderBy: { version: "desc" },
        take: 1,
        include: {
          evidences: true,
          reviews: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });

  const candidates = questions.filter((q) => {
    const latest = q.versions[0];
    return (
      latest &&
      (latest.status === "HUMAN_REVIEW" || latest.status === "TECHNICALLY_CHECKED")
    );
  });

  const approvedQuestionIds: string[] = [];
  let stillNeedsReviewCount = 0;
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, opts?.concurrency ?? 5), candidates.length);
  const effort = opts?.reasoningEffort ?? "medium";

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      const q = candidates[idx];
      if (!q) break;
      const latest = q.versions[0]!;

      if (latest.status === "TECHNICALLY_CHECKED") {
        try {
          await approveQuestionVersion(db, q.id, {
            versionId: latest.id,
            rationale:
              "Approved after passing blind independent review agreement (AI Fix & Re-Verify batch).",
          });
          approvedQuestionIds.push(q.id);
          continue;
        } catch {
          stillNeedsReviewCount += 1;
          continue;
        }
      }

      try {
        const lastReview = latest.reviews[0];
        const discrepancies = safeJsonParse<string[]>(
          lastReview?.discrepanciesJson ?? "[]",
          []
        );
        const currentDraft = {
          domainId: latest.domainId,
          taskId: latest.taskId,
          difficulty: latest.difficulty,
          type: latest.type,
          selectionCount: latest.selectionCount,
          stem: latest.stem,
          options: safeJsonParse<Array<{ id: string; text: string; explanation: string }>>(
            latest.optionsJson,
            []
          ),
          correctOptionIds: safeJsonParse<string[]>(latest.correctOptionIdsJson, []),
          winningRationale: latest.winningRationale,
          decidingRule: latest.decidingRule,
          awsServices: safeJsonParse<string[]>(latest.awsServicesJson, []),
          requirementTags: safeJsonParse<string[]>(latest.requirementTagsJson, []),
          misconceptionTags: safeJsonParse<string[]>(latest.misconceptionTagsJson, []),
          evidence: latest.evidences.map((e) => ({
            sourceTitle: e.sourceTitle,
            url: e.url,
            relevantFact: e.relevantFact,
          })),
          requiresSourceVerification: true,
        };

        const revPrompt = buildRevisionPrompt({
          draft: currentDraft,
          criticalErrors: discrepancies,
          sourceConcerns: [],
          reviewerNotes: lastReview?.notes ?? "Fix technical precision and eliminate ambiguity.",
        });

        const start = Date.now();
        const revisedRes = await genAdapter.generateStructured<unknown>({
          modelId: resolvedGen.modelId,
          instructions: revPrompt.instructions,
          input: revPrompt.input,
          schemaName: "saa_c03_draft_question",
          schema: GENERATED_QUESTION_JSON_SCHEMA,
          timeoutMs: GENERATE_TIMEOUT_MS,
          reasoningEffort: effort,
        });
        await recordLlmAudit(db, {
          provider: resolvedGen.provider,
          modelId: resolvedGen.modelId,
          stage: "repair",
          usage: revisedRes.usage,
          status: "ok",
          elapsedMs: Date.now() - start,
          requestId: revisedRes.requestId,
        });

        const parsedDraft = GeneratedDraftOutputSchema.safeParse(revisedRes.data);
        const contentCheck = parsedDraft.success
          ? QuestionVersionContentSchema.safeParse({
              examCode: EXAM_GUIDE_METADATA.examCode,
              guideRevision: EXAM_GUIDE_METADATA.guideRevision,
              ...parsedDraft.data,
            })
          : null;

        if (!parsedDraft.success || !contentCheck?.success) {
          stillNeedsReviewCount += 1;
          continue;
        }

        const revised = parsedDraft.data;
        const vNextDetail = await createNewQuestionVersion(db, q.id, {
          content: {
            examCode: EXAM_GUIDE_METADATA.examCode,
            guideRevision: EXAM_GUIDE_METADATA.guideRevision,
            domainId: revised.domainId,
            taskId: revised.taskId,
            topics: [revised.taskId],
            awsServices: revised.awsServices,
            requirementTags: revised.requirementTags,
            misconceptionTags: revised.misconceptionTags,
            difficulty: revised.difficulty,
            type: revised.type,
            stem: revised.stem,
            selectionCount: revised.selectionCount,
            options: revised.options,
            correctOptionIds: revised.correctOptionIds,
            winningRationale: revised.winningRationale,
            decidingRule: revised.decidingRule,
            allowOptionShuffle: true,
          },
          evidences: revised.evidence.map((e) => ({
            sourceTitle: e.sourceTitle,
            url: e.url,
            relevantFact: e.relevantFact,
            verificationStatus: "unverified" as const,
          })),
          notes: `AI Fix & Re-Verify revision (${resolvedGen.provider}/${resolvedGen.modelId}).`,
        });
        const vNext = vNextDetail.versions[0]!;

        const reviewRes = await runBlindReviewForVersion({
          db,
          questionId: q.id,
          versionId: vNext.id,
          draft: revised,
          revAdapter,
          reviewer: resolvedRev,
          generator: resolvedGen,
          autoApproveChecked: true,
        });

        if (reviewRes.approved) {
          approvedQuestionIds.push(q.id);
        } else {
          stillNeedsReviewCount += 1;
        }
      } catch {
        stillNeedsReviewCount += 1;
      }
    }
  });

  await Promise.all(workers);

  return {
    processedCount: candidates.length,
    approvedCount: approvedQuestionIds.length,
    stillNeedsReviewCount,
    approvedQuestionIds,
  };
}
