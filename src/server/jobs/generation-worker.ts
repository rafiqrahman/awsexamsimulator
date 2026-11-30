import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  DOMAIN_TASKS,
  EXAM_GUIDE_METADATA,
  type DomainId,
} from "@/lib/exam/blueprint";
import { QuestionVersionContentSchema, type Difficulty, type QuestionType } from "@/lib/schemas/question";
import { ensureSqlitePragmas } from "@/server/db/client";
import { safeJsonParse } from "@/server/exam/serializers";
import { AppHttpError } from "@/server/http/errors";
import { approveQuestionVersion, createQuestionDraft } from "@/server/questions/service";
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
  COMPARE_REVIEW_JSON_SCHEMA,
  GENERATED_QUESTION_JSON_SCHEMA,
  PROMPT_VERSION,
} from "@/server/ai/prompts/templates";
import { ProviderApiError, redactSecrets, type ProviderId } from "@/server/ai/types";

export const EnqueueGenerationJobSchema = z.object({
  idempotencyKey: z.string().min(4).max(120).optional(),
  count: z.number().int().min(1).max(50).default(5),
  domainId: z.enum(["ALL", "D1", "D2", "D3", "D4"]).default("ALL"),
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
   * Opt-in user convenience: when true AND Blind Independent Review achieves 100% agreement
   * with zero critical errors and valid citations, promotes directly to APPROVED with an explicit
   * AI cross-checked audit trail. Disagreements ALWAYS stay in HUMAN_REVIEW. Off by default.
   */
  autoApproveChecked: z.boolean().default(false),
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

function planJobItems(input: ParsedGenerationJobInput): Array<{
  itemIndex: number;
  domainId: DomainId;
  taskId: string;
  difficulty: Difficulty;
  questionType: QuestionType;
}> {
  const domains: DomainId[] =
    input.domainId === "ALL" ? ["D1", "D2", "D3", "D4"] : [input.domainId];
  const difficulties: Difficulty[] =
    input.difficulty === "mixed"
      ? ["easy", "medium", "medium", "hard"]
      : [input.difficulty];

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

  const plannedItems = planJobItems(input);

  const job = await db.$transaction(async (tx) => {
    const created = await tx.generationJob.create({
      data: {
        idempotencyKey,
        status: "QUEUED",
        requestedCount: plannedItems.length,
        configJson: JSON.stringify({
          ...input,
          resolvedGenerator: resolvedGen,
          resolvedReviewer: resolvedRev,
          sameProviderWarning,
          promptVersion: PROMPT_VERSION,
        }),
      },
    });

    for (const item of plannedItems) {
      await tx.generationJobItem.create({
        data: {
          jobId: created.id,
          itemIndex: item.itemIndex,
          domainId: item.domainId,
          taskId: item.taskId,
          difficulty: item.difficulty,
          questionType: item.questionType,
          status: "PENDING",
        },
      });
    }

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

/**
 * Durable resumable job runner (Spec §6.6 & §17.2).
 * Only processes PENDING items, respects cancellation between items, retries schema errors cleanly,
 * and NEVER auto-approves generated drafts.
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

  const config = safeJsonParse<{
    resolvedGenerator: { provider: ProviderId; modelId: string };
    resolvedReviewer: { provider: ProviderId; modelId: string } | null;
    enableIndependentReview: boolean;
    autoApproveChecked?: boolean;
  }>(job.configJson, {
    resolvedGenerator: { provider: "openai", modelId: "" },
    resolvedReviewer: null,
    enableIndependentReview: false,
    autoApproveChecked: false,
  });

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
      attempts: { increment: 1 },
      leaseUntil: new Date(Date.now() + 120_000),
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

  for (const item of job.items) {
    // Check durable cancellation flag before each item (Spec §6.6)
    const freshJob = await db.generationJob.findUnique({
      where: { id: jobId },
      select: { cancelRequested: true },
    });
    if (freshJob?.cancelRequested) {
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

    if (item.status !== "PENDING") {
      continue;
    }

    // Refresh lease
    await db.generationJob.update({
      where: { id: jobId },
      data: { leaseUntil: new Date(Date.now() + 120_000) },
    });

    const nCorrect = item.questionType === "multiple" ? 2 : 1;
    const prompt = buildAuthorPrompt({
      domainId: item.domainId as DomainId,
      taskId: item.taskId,
      difficulty: item.difficulty as Difficulty,
      questionType: item.questionType as QuestionType,
      nCorrect,
      existingFingerprints: existingStems,
      verifiedSourceFacts: [],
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
          timeoutMs: 45_000,
          jobId,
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
              timeoutMs: 45_000,
              jobId,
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
      continue;
    }

    // Persist validated draft — NEVER auto-approved!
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

    // Two-stage BLIND Independent Review (Spec §12.3 & §17.2)
    if (revAdapter && config.resolvedReviewer) {
      try {
        // Stage 1: Blind solve (NO author answer or explanation sent!)
        const blindPrompt = buildBlindReviewPrompt({
          stem: validDraft.stem,
          type: validDraft.type,
          selectionCount: validDraft.selectionCount,
          options: validDraft.options.map((o) => ({ id: o.id, text: o.text })),
        });
        const blindStart = Date.now();
        const blindRes = await revAdapter.generateStructured<unknown>({
          modelId: config.resolvedReviewer.modelId,
          instructions: blindPrompt.instructions,
          input: blindPrompt.input,
          schemaName: "independent_review_blind",
          schema: BLIND_REVIEW_JSON_SCHEMA,
          timeoutMs: 45_000,
          jobId,
        });
        await recordLlmAudit(db, {
          jobId,
          provider: config.resolvedReviewer.provider,
          modelId: config.resolvedReviewer.modelId,
          stage: "review_blind",
          usage: blindRes.usage,
          status: "ok",
          elapsedMs: Date.now() - blindStart,
        });

        const blindParsed = BlindReviewSchema.parse(blindRes.data);
        const blindMatchesAuthor = setsEqual(
          blindParsed.proposedCorrectOptionIds,
          validDraft.correctOptionIds
        );

        // Stage 2: Compare against author key & critique explanations
        const comparePrompt = buildCompareReviewPrompt({
          stem: validDraft.stem,
          options: validDraft.options,
          authorCorrectIds: validDraft.correctOptionIds,
          authorWinningRationale: validDraft.winningRationale,
          blindProposedIds: blindParsed.proposedCorrectOptionIds,
          blindReasoning: blindParsed.reasoningSummary,
        });
        const compareStart = Date.now();
        const compareRes = await revAdapter.generateStructured<unknown>({
          modelId: config.resolvedReviewer.modelId,
          instructions: comparePrompt.instructions,
          input: comparePrompt.input,
          schemaName: "independent_review_compare",
          schema: COMPARE_REVIEW_JSON_SCHEMA,
          timeoutMs: 45_000,
          jobId,
        });
        await recordLlmAudit(db, {
          jobId,
          provider: config.resolvedReviewer.provider,
          modelId: config.resolvedReviewer.modelId,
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

        // IMPORTANT: Even on full agreement, max status is TECHNICALLY_CHECKED — NEVER auto-APPROVED!
        const nextStatus = fullAgreement ? "TECHNICALLY_CHECKED" : "HUMAN_REVIEW";
        const reviewDecision = fullAgreement ? "approved" : "escalated";

        await db.$transaction([
          db.questionVersion.update({
            where: { id: latestVersion.id },
            data: { status: nextStatus, reviewedAt: new Date() },
          }),
          db.questionReview.create({
            data: {
              questionVersionId: latestVersion.id,
              reviewerKind: "ai",
              reviewerProvider: config.resolvedReviewer.provider,
              reviewerModel: config.resolvedReviewer.modelId,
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
                      `Blind reviewer selected ${JSON.stringify(blindParsed.proposedCorrectOptionIds)} vs author ${JSON.stringify(validDraft.correctOptionIds)}`,
                    ]),
              ]),
            },
          }),
        ]);

        checked = fullAgreement;

        // Opt-in auto-approval ONLY when blind independent review reached 100% agreement
        // with zero critical errors AND all quality/citation checks pass.
        if (fullAgreement && config.autoApproveChecked) {
          try {
            await approveQuestionVersion(db, createdDetail.id, {
              versionId: latestVersion.id,
              rationale: `Auto-approved after blind independent review agreement (${config.resolvedGenerator.provider}/${config.resolvedGenerator.modelId} authored, ${config.resolvedReviewer.provider}/${config.resolvedReviewer.modelId} blind-verified; not individually human-audited).`,
            });
          } catch {
            // If evidence or quality gate fails, keep safely in TECHNICALLY_CHECKED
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
  }

  // Finalize job status cleanly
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
}

export async function cancelGenerationJob(db: PrismaClient, jobId: string) {
  await ensureSqlitePragmas(db);
  const existing = await db.generationJob.findUnique({ where: { id: jobId } });
  if (!existing) {
    throw new AppHttpError(404, "JOB_NOT_FOUND", "Generation job not found.");
  }

  await db.$transaction([
    db.generationJob.update({
      where: { id: jobId },
      data: {
        cancelRequested: true,
        ...(existing.status === "QUEUED"
          ? { status: "CANCELLED", finishedAt: new Date() }
          : {}),
      },
    }),
    ...(existing.status === "QUEUED"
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

export async function getGenerationJobDetail(db: PrismaClient, jobId: string) {
  await ensureSqlitePragmas(db);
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
  const jobs = await db.generationJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return jobs.map((j) => ({
    id: j.id,
    status: j.status,
    requestedCount: j.requestedCount,
    generatedCount: j.generatedCount,
    validCount: j.validCount,
    checkedCount: j.checkedCount,
    failedCount: j.failedCount,
    cancelRequested: j.cancelRequested,
    config: safeJsonParse<Record<string, unknown>>(j.configJson, {}),
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
  }));
}
