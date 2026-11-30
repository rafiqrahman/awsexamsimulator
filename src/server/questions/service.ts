import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { EXAM_GUIDE_METADATA, type DomainId } from "@/lib/exam/blueprint";
import {
  EvidenceSchema,
  QuestionVersionContentSchema,
  type AnswerOption,
  type EvidenceItem,
  type QuestionStatus,
} from "@/lib/schemas/question";
import { ensureSqlitePragmas } from "@/server/db/client";
import { safeJsonParse } from "@/server/exam/serializers";
import { AppHttpError } from "@/server/http/errors";
import { findNearDuplicates } from "@/server/questions/duplicate";
import { evaluateQuestionQuality } from "@/server/questions/validation";

export const CreateQuestionInputSchema = z.object({
  externalKey: z.string().min(1).max(120).optional(),
  content: QuestionVersionContentSchema,
  evidences: z.array(EvidenceSchema).default([]),
  authoredBy: z
    .object({
      kind: z.enum(["human", "ai"]),
      provider: z.string().optional(),
      model: z.string().optional(),
      note: z.string().optional(),
    })
    .default({ kind: "human" }),
  promptVersion: z.string().optional(),
  initialStatus: z.enum(["DRAFT", "SCHEMA_VALID", "HUMAN_REVIEW"]).optional(),
});

export type CreateQuestionInput = z.infer<typeof CreateQuestionInputSchema>;

export const SourceDocumentInputSchema = z.object({
  url: z.string().url(),
  title: z.string().min(1),
  publisher: z.string().default("AWS"),
  service: z.string().optional(),
  licensingNotes: z.string().optional(),
  snapshotText: z.string().max(10000).optional(),
});

function computeContentHash(content: z.infer<typeof QuestionVersionContentSchema>): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        domainId: content.domainId,
        taskId: content.taskId,
        type: content.type,
        stem: content.stem.trim(),
        options: content.options.map((o) => ({ id: o.id, text: o.text.trim() })),
        correctOptionIds: [...content.correctOptionIds].sort(),
      })
    )
    .digest("hex");
}

/**
 * Strips potentially unsafe HTML tags from imported/authored plain text fields (Spec §16.2).
 */
export function sanitizePlainText(input: string): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();
}

export async function listAdminQuestions(
  db: PrismaClient,
  filters: {
    status?: string;
    domainId?: string;
    taskId?: string;
    difficulty?: string;
    search?: string;
    includeTestFixtures?: boolean;
    limit?: number;
    offset?: number;
  } = {}
) {
  await ensureSqlitePragmas(db);

  const includeTestFixtures = filters.includeTestFixtures ?? false;
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);

  const questions = await db.question.findMany({
    where: {
      isTestFixture: includeTestFixtures ? undefined : false,
    },
    include: {
      versions: {
        orderBy: { version: "desc" },
        include: {
          evidences: true,
          reviews: { orderBy: { createdAt: "desc" }, take: 3 },
        },
      },
      issues: {
        where: { status: "open" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const rows = questions
    .map((q) => {
      const latest = q.versions[0];
      if (!latest) return null;
      return {
        questionId: q.id,
        externalKey: q.externalKey,
        isTestFixture: q.isTestFixture,
        versionCount: q.versions.length,
        latestVersionId: latest.id,
        version: latest.version,
        domainId: latest.domainId as DomainId,
        taskId: latest.taskId,
        difficulty: latest.difficulty,
        type: latest.type,
        stem: latest.stem,
        status: latest.status as QuestionStatus,
        guideRevision: latest.guideRevision,
        evidenceCount: latest.evidences.length,
        openIssueCount: q.issues.length,
        reviewCount: latest.reviews.length,
        lastVerifiedAt: latest.lastVerifiedAt?.toISOString() ?? null,
        approvedAt: latest.approvedAt?.toISOString() ?? null,
        createdAt: latest.createdAt.toISOString(),
        authoredBy: safeJsonParse<{ kind: string; provider?: string; model?: string }>(
          latest.authoredByJson,
          { kind: "human" }
        ),
      };
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .filter((r) => {
      if (filters.status && filters.status !== "ALL" && r.status !== filters.status) {
        return false;
      }
      if (filters.domainId && filters.domainId !== "ALL" && r.domainId !== filters.domainId) {
        return false;
      }
      if (filters.taskId && filters.taskId !== "ALL" && r.taskId !== filters.taskId) {
        return false;
      }
      if (
        filters.difficulty &&
        filters.difficulty !== "ALL" &&
        r.difficulty !== filters.difficulty
      ) {
        return false;
      }
      if (filters.search && filters.search.trim().length > 0) {
        const needle = filters.search.trim().toLowerCase();
        const hay = `${r.stem} ${r.taskId} ${r.externalKey ?? ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });

  return {
    total: rows.length,
    items: rows.slice(offset, offset + limit),
  };
}

export async function getAdminQuestionDetail(db: PrismaClient, questionId: string) {
  await ensureSqlitePragmas(db);

  const question = await db.question.findUnique({
    where: { id: questionId },
    include: {
      versions: {
        orderBy: { version: "desc" },
        include: {
          evidences: true,
          reviews: { orderBy: { createdAt: "desc" } },
        },
      },
      issues: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!question) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question not found.");
  }

  const latest = question.versions[0];
  let duplicates: ReturnType<typeof findNearDuplicates> = [];
  if (latest) {
    const others = await db.questionVersion.findMany({
      where: {
        isTestFixture: false,
        questionId: { not: question.id },
      },
      select: {
        id: true,
        questionId: true,
        stem: true,
      },
      take: 500,
    });
    duplicates = findNearDuplicates(
      latest.stem,
      others.map((o) => ({
        questionId: o.questionId,
        questionVersionId: o.id,
        stem: o.stem,
      })),
      { threshold: 0.5, excludeQuestionId: question.id }
    ).slice(0, 5);
  }

  return {
    id: question.id,
    externalKey: question.externalKey,
    isTestFixture: question.isTestFixture,
    latestVersionId: question.latestVersionId,
    createdAt: question.createdAt.toISOString(),
    updatedAt: question.updatedAt.toISOString(),
    duplicates,
    issues: question.issues.map((i) => ({
      id: i.id,
      category: i.category,
      details: i.details,
      status: i.status,
      resolution: i.resolution,
      createdAt: i.createdAt.toISOString(),
      resolvedAt: i.resolvedAt?.toISOString() ?? null,
    })),
    versions: question.versions.map((v) => {
      const options = safeJsonParse<AnswerOption[]>(v.optionsJson, []);
      const correctOptionIds = safeJsonParse<string[]>(v.correctOptionIdsJson, []);
      const content = {
        examCode: v.examCode as "SAA-C03",
        guideRevision: v.guideRevision,
        domainId: v.domainId as DomainId,
        taskId: v.taskId,
        topics: safeJsonParse<string[]>(v.topicsJson, []),
        awsServices: safeJsonParse<string[]>(v.awsServicesJson, []),
        requirementTags: safeJsonParse<string[]>(v.requirementTagsJson, []),
        misconceptionTags: safeJsonParse<string[]>(v.misconceptionTagsJson, []),
        difficulty: v.difficulty as "easy" | "medium" | "hard",
        type: v.type as "single" | "multiple",
        stem: v.stem,
        selectionCount: v.selectionCount,
        options,
        correctOptionIds,
        winningRationale: v.winningRationale,
        decidingRule: v.decidingRule,
        allowOptionShuffle: v.allowOptionShuffle,
      };
      const evidences: EvidenceItem[] = v.evidences.map((e) => ({
        sourceTitle: e.sourceTitle,
        url: e.url,
        relevantFact: e.relevantFact,
        capturedAt: e.capturedAt.toISOString(),
        verifiedAt: e.verifiedAt?.toISOString() ?? null,
        verificationStatus: e.verificationStatus as EvidenceItem["verificationStatus"],
      }));
      const quality = evaluateQuestionQuality({ content, evidences });

      return {
        id: v.id,
        version: v.version,
        status: v.status as QuestionStatus,
        content,
        evidences,
        quality,
        authoredBy: safeJsonParse(v.authoredByJson, { kind: "human" }),
        promptVersion: v.promptVersion,
        contentHash: v.contentHash,
        createdAt: v.createdAt.toISOString(),
        reviewedAt: v.reviewedAt?.toISOString() ?? null,
        approvedAt: v.approvedAt?.toISOString() ?? null,
        lastVerifiedAt: v.lastVerifiedAt?.toISOString() ?? null,
        reviews: v.reviews.map((r) => ({
          id: r.id,
          reviewerKind: r.reviewerKind,
          reviewerProvider: r.reviewerProvider,
          reviewerModel: r.reviewerModel,
          decision: r.decision,
          notes: r.notes,
          rubricResults: safeJsonParse<Record<string, unknown>>(r.rubricResultsJson, {}),
          discrepancies: safeJsonParse<string[]>(r.discrepanciesJson, []),
          createdAt: r.createdAt.toISOString(),
        })),
      };
    }),
  };
}

export async function createQuestionDraft(
  db: PrismaClient,
  rawInput: CreateQuestionInput
) {
  await ensureSqlitePragmas(db);
  const input = CreateQuestionInputSchema.parse(rawInput);

  const sanitizedContent = {
    ...input.content,
    stem: sanitizePlainText(input.content.stem),
    winningRationale: sanitizePlainText(input.content.winningRationale),
    decidingRule: sanitizePlainText(input.content.decidingRule),
    options: input.content.options.map((o) => ({
      id: o.id.trim(),
      text: sanitizePlainText(o.text),
      explanation: sanitizePlainText(o.explanation),
    })),
  };

  const quality = evaluateQuestionQuality({
    content: sanitizedContent,
    evidences: input.evidences,
  });

  // Never auto-approve on creation (Spec §6.4 & §15.1)
  const status: QuestionStatus =
    input.initialStatus ?? (quality.schemaValid ? "SCHEMA_VALID" : "DRAFT");
  const contentHash = computeContentHash(sanitizedContent);

  const created = await db.$transaction(async (tx) => {
    const question = await tx.question.create({
      data: {
        externalKey: input.externalKey,
        isTestFixture: false,
      },
    });

    const qv = await tx.questionVersion.create({
      data: {
        questionId: question.id,
        version: 1,
        examCode: sanitizedContent.examCode,
        guideRevision: sanitizedContent.guideRevision,
        domainId: sanitizedContent.domainId,
        taskId: sanitizedContent.taskId,
        topicsJson: JSON.stringify(sanitizedContent.topics),
        awsServicesJson: JSON.stringify(sanitizedContent.awsServices),
        requirementTagsJson: JSON.stringify(sanitizedContent.requirementTags),
        misconceptionTagsJson: JSON.stringify(sanitizedContent.misconceptionTags),
        difficulty: sanitizedContent.difficulty,
        type: sanitizedContent.type,
        stem: sanitizedContent.stem,
        selectionCount: sanitizedContent.selectionCount,
        optionsJson: JSON.stringify(sanitizedContent.options),
        correctOptionIdsJson: JSON.stringify(sanitizedContent.correctOptionIds),
        winningRationale: sanitizedContent.winningRationale,
        decidingRule: sanitizedContent.decidingRule,
        authoredByJson: JSON.stringify(input.authoredBy),
        promptVersion: input.promptVersion,
        status,
        isTestFixture: false,
        allowOptionShuffle: sanitizedContent.allowOptionShuffle,
        contentHash,
      },
    });

    for (const ev of input.evidences) {
      await tx.questionEvidence.create({
        data: {
          questionVersionId: qv.id,
          sourceTitle: sanitizePlainText(ev.sourceTitle),
          url: ev.url,
          relevantFact: sanitizePlainText(ev.relevantFact),
          verificationStatus: ev.verificationStatus ?? "unverified",
        },
      });
    }

    await tx.question.update({
      where: { id: question.id },
      data: { latestVersionId: qv.id },
    });

    return { questionId: question.id, versionId: qv.id };
  });

  return getAdminQuestionDetail(db, created.questionId);
}

/**
 * Editing any question ALWAYS creates a new immutable QuestionVersion (Spec §6.4 & §8.3).
 * Existing APPROVED versions are NEVER mutated in place.
 */
export async function createNewQuestionVersion(
  db: PrismaClient,
  questionId: string,
  rawInput: {
    content: z.infer<typeof QuestionVersionContentSchema>;
    evidences: EvidenceItem[];
    notes?: string;
  }
) {
  await ensureSqlitePragmas(db);
  const parsedContent = QuestionVersionContentSchema.parse(rawInput.content);
  const parsedEvidences = z.array(EvidenceSchema).parse(rawInput.evidences);

  const sanitizedContent = {
    ...parsedContent,
    stem: sanitizePlainText(parsedContent.stem),
    winningRationale: sanitizePlainText(parsedContent.winningRationale),
    decidingRule: sanitizePlainText(parsedContent.decidingRule),
    options: parsedContent.options.map((o) => ({
      id: o.id.trim(),
      text: sanitizePlainText(o.text),
      explanation: sanitizePlainText(o.explanation),
    })),
  };

  const existing = await db.question.findUnique({
    where: { id: questionId },
    include: {
      versions: { orderBy: { version: "desc" }, take: 1 },
    },
  });

  if (!existing) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question not found.");
  }

  const nextVersionNum = (existing.versions[0]?.version ?? 0) + 1;
  const quality = evaluateQuestionQuality({
    content: sanitizedContent,
    evidences: parsedEvidences,
  });
  const contentHash = computeContentHash(sanitizedContent);

  await db.$transaction(async (tx) => {
    const qv = await tx.questionVersion.create({
      data: {
        questionId,
        version: nextVersionNum,
        examCode: sanitizedContent.examCode,
        guideRevision: sanitizedContent.guideRevision,
        domainId: sanitizedContent.domainId,
        taskId: sanitizedContent.taskId,
        topicsJson: JSON.stringify(sanitizedContent.topics),
        awsServicesJson: JSON.stringify(sanitizedContent.awsServices),
        requirementTagsJson: JSON.stringify(sanitizedContent.requirementTags),
        misconceptionTagsJson: JSON.stringify(sanitizedContent.misconceptionTags),
        difficulty: sanitizedContent.difficulty,
        type: sanitizedContent.type,
        stem: sanitizedContent.stem,
        selectionCount: sanitizedContent.selectionCount,
        optionsJson: JSON.stringify(sanitizedContent.options),
        correctOptionIdsJson: JSON.stringify(sanitizedContent.correctOptionIds),
        winningRationale: sanitizedContent.winningRationale,
        decidingRule: sanitizedContent.decidingRule,
        authoredByJson: JSON.stringify({
          kind: "human",
          note: rawInput.notes ?? `Edited to v${nextVersionNum}`,
        }),
        status: quality.schemaValid ? "HUMAN_REVIEW" : "DRAFT",
        isTestFixture: existing.isTestFixture,
        allowOptionShuffle: sanitizedContent.allowOptionShuffle,
        contentHash,
      },
    });

    for (const ev of parsedEvidences) {
      await tx.questionEvidence.create({
        data: {
          questionVersionId: qv.id,
          sourceTitle: sanitizePlainText(ev.sourceTitle),
          url: ev.url,
          relevantFact: sanitizePlainText(ev.relevantFact),
          verificationStatus: ev.verificationStatus ?? "unverified",
        },
      });
    }

    await tx.question.update({
      where: { id: questionId },
      data: { latestVersionId: qv.id },
    });
  });

  return getAdminQuestionDetail(db, questionId);
}

export async function approveQuestionVersion(
  db: PrismaClient,
  questionId: string,
  opts: { versionId?: string; rationale: string }
) {
  await ensureSqlitePragmas(db);
  const question = await db.question.findUnique({
    where: { id: questionId },
    include: {
      versions: {
        orderBy: { version: "desc" },
        include: { evidences: true },
      },
    },
  });

  if (!question) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question not found.");
  }

  const target = opts.versionId
    ? question.versions.find((v) => v.id === opts.versionId)
    : question.versions[0];

  if (!target) {
    throw new AppHttpError(404, "VERSION_NOT_FOUND", "Question version not found.");
  }

  if (target.status === "REJECTED") {
    throw new AppHttpError(
      409,
      "VERSION_REJECTED",
      "Rejected versions are terminal. Create a new version to revise and approve."
    );
  }

  const content = {
    examCode: target.examCode as "SAA-C03",
    guideRevision: target.guideRevision,
    domainId: target.domainId as DomainId,
    taskId: target.taskId,
    topics: safeJsonParse<string[]>(target.topicsJson, []),
    awsServices: safeJsonParse<string[]>(target.awsServicesJson, []),
    requirementTags: safeJsonParse<string[]>(target.requirementTagsJson, []),
    misconceptionTags: safeJsonParse<string[]>(target.misconceptionTagsJson, []),
    difficulty: target.difficulty as "easy" | "medium" | "hard",
    type: target.type as "single" | "multiple",
    stem: target.stem,
    selectionCount: target.selectionCount,
    options: safeJsonParse<AnswerOption[]>(target.optionsJson, []),
    correctOptionIds: safeJsonParse<string[]>(target.correctOptionIdsJson, []),
    winningRationale: target.winningRationale,
    decidingRule: target.decidingRule,
    allowOptionShuffle: target.allowOptionShuffle,
  };

  const evidences: EvidenceItem[] = target.evidences.map((e) => ({
    sourceTitle: e.sourceTitle,
    url: e.url,
    relevantFact: e.relevantFact,
    verificationStatus: e.verificationStatus as EvidenceItem["verificationStatus"],
  }));

  const quality = evaluateQuestionQuality({ content, evidences });
  if (!quality.canApprove) {
    throw new AppHttpError(
      422,
      "APPROVAL_GATE_FAILED",
      "Question does not satisfy mandatory approval checks.",
      { issues: quality.issues }
    );
  }

  const now = new Date();
  await db.$transaction(async (tx) => {
    // Supersede any older APPROVED versions of the same logical question
    await tx.questionVersion.updateMany({
      where: {
        questionId,
        id: { not: target.id },
        status: "APPROVED",
      },
      data: {
        status: "DEPRECATED",
      },
    });

    await tx.questionVersion.update({
      where: { id: target.id },
      data: {
        status: "APPROVED",
        reviewedAt: now,
        approvedAt: now,
        lastVerifiedAt: now,
      },
    });

    await tx.questionReview.create({
      data: {
        questionVersionId: target.id,
        reviewerKind: "human",
        decision: "approved",
        notes: sanitizePlainText(opts.rationale || "Approved via human review gate."),
        rubricResultsJson: JSON.stringify({ qualityIssues: quality.issues }),
      },
    });

    await tx.question.update({
      where: { id: questionId },
      data: { latestVersionId: target.id },
    });
  });

  return getAdminQuestionDetail(db, questionId);
}

/**
 * Bulk-approves ONLY non-fixture items that already passed Blind Independent Review (TECHNICALLY_CHECKED)
 * and satisfy all mandatory schema + evidence approval checks.
 * Never approves DRAFT, SCHEMA_VALID, HUMAN_REVIEW (conflicted), or REJECTED items.
 */
export async function bulkApproveTechnicallyChecked(
  db: PrismaClient,
  rationale = "Bulk-approved after blind independent review agreement (AI cross-checked; not individually human-verified)."
): Promise<{ approvedCount: number; skippedCount: number; approvedQuestionIds: string[] }> {
  await ensureSqlitePragmas(db);

  const candidates = await db.questionVersion.findMany({
    where: {
      isTestFixture: false,
      status: "TECHNICALLY_CHECKED",
    },
    orderBy: [{ questionId: "asc" }, { version: "desc" }],
  });

  const seenQuestions = new Set<string>();
  const approvedQuestionIds: string[] = [];
  let skippedCount = 0;

  for (const cand of candidates) {
    if (seenQuestions.has(cand.questionId)) continue;
    seenQuestions.add(cand.questionId);
    try {
      await approveQuestionVersion(db, cand.questionId, {
        versionId: cand.id,
        rationale,
      });
      approvedQuestionIds.push(cand.questionId);
    } catch {
      skippedCount += 1;
    }
  }

  return {
    approvedCount: approvedQuestionIds.length,
    skippedCount,
    approvedQuestionIds,
  };
}

export async function rejectQuestionVersion(
  db: PrismaClient,
  questionId: string,
  opts: { versionId?: string; reason: string }
) {
  await ensureSqlitePragmas(db);
  const question = await db.question.findUnique({
    where: { id: questionId },
    include: { versions: { orderBy: { version: "desc" } } },
  });
  if (!question) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question not found.");
  }
  const target = opts.versionId
    ? question.versions.find((v) => v.id === opts.versionId)
    : question.versions[0];
  if (!target) {
    throw new AppHttpError(404, "VERSION_NOT_FOUND", "Question version not found.");
  }
  if (target.status === "APPROVED") {
    throw new AppHttpError(
      409,
      "CANNOT_REJECT_APPROVED",
      "Approved versions cannot be rejected directly; quarantine or deprecate instead."
    );
  }

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.questionVersion.update({
      where: { id: target.id },
      data: { status: "REJECTED", reviewedAt: now },
    });
    await tx.questionReview.create({
      data: {
        questionVersionId: target.id,
        reviewerKind: "human",
        decision: "rejected",
        notes: sanitizePlainText(opts.reason),
      },
    });
  });

  return getAdminQuestionDetail(db, questionId);
}

export async function quarantineQuestionVersion(
  db: PrismaClient,
  questionId: string,
  opts: { versionId?: string; reason: string }
) {
  await ensureSqlitePragmas(db);
  const question = await db.question.findUnique({
    where: { id: questionId },
    include: { versions: { orderBy: { version: "desc" } } },
  });
  if (!question) {
    throw new AppHttpError(404, "QUESTION_NOT_FOUND", "Question not found.");
  }
  const target = opts.versionId
    ? question.versions.find((v) => v.id === opts.versionId)
    : question.versions[0];
  if (!target) {
    throw new AppHttpError(404, "VERSION_NOT_FOUND", "Question version not found.");
  }

  await db.$transaction(async (tx) => {
    await tx.questionVersion.update({
      where: { id: target.id },
      data: { status: "QUARANTINED" },
    });
    await tx.questionIssue.create({
      data: {
        questionId,
        category: "other",
        details: `Quarantined v${target.version}: ${sanitizePlainText(opts.reason)}`,
        status: "open",
      },
    });
  });

  return getAdminQuestionDetail(db, questionId);
}

export async function listSources(db: PrismaClient) {
  await ensureSqlitePragmas(db);
  const rows = await db.sourceDocument.findMany({
    orderBy: { retrievedAt: "desc" },
    include: { _count: { select: { evidences: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    url: r.url,
    title: r.title,
    publisher: r.publisher,
    service: r.service,
    licensingNotes: r.licensingNotes,
    retrievedAt: r.retrievedAt.toISOString(),
    checkedAt: r.checkedAt?.toISOString() ?? null,
    evidenceCount: r._count.evidences,
  }));
}

export async function upsertSourceDocument(
  db: PrismaClient,
  raw: z.infer<typeof SourceDocumentInputSchema>
) {
  await ensureSqlitePragmas(db);
  const parsed = SourceDocumentInputSchema.parse(raw);

  // Restrict to http(s) URLs only (no file:// or javascript:)
  const u = new URL(parsed.url);
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new AppHttpError(400, "INVALID_SOURCE_URL", "Source URL must use http or https.");
  }

  const contentHash = parsed.snapshotText
    ? crypto.createHash("sha256").update(parsed.snapshotText).digest("hex")
    : undefined;

  return db.sourceDocument.upsert({
    where: { url: parsed.url },
    create: {
      url: parsed.url,
      title: sanitizePlainText(parsed.title),
      publisher: sanitizePlainText(parsed.publisher),
      service: parsed.service ? sanitizePlainText(parsed.service) : null,
      licensingNotes: parsed.licensingNotes ? sanitizePlainText(parsed.licensingNotes) : null,
      snapshotText: parsed.snapshotText ?? null,
      contentHash: contentHash ?? null,
    },
    update: {
      title: sanitizePlainText(parsed.title),
      publisher: sanitizePlainText(parsed.publisher),
      service: parsed.service ? sanitizePlainText(parsed.service) : null,
      licensingNotes: parsed.licensingNotes ? sanitizePlainText(parsed.licensingNotes) : null,
      ...(parsed.snapshotText !== undefined
        ? { snapshotText: parsed.snapshotText, contentHash }
        : {}),
      checkedAt: new Date(),
    },
  });
}

export interface BankExportBundle {
  schemaVersion: string;
  examCode: string;
  guideRevision: string;
  exportedAt: string;
  approvedOnly: boolean;
  includesSecrets: false;
  questions: Array<{
    externalKey: string;
    version: number;
    status: string;
    content: z.infer<typeof QuestionVersionContentSchema>;
    evidences: EvidenceItem[];
    approvedAt: string | null;
    lastVerifiedAt: string | null;
  }>;
}

/**
 * Generates a sanitized, Git-shareable JSON question bank (Spec §15.2 & friend-sharing workflow).
 * NEVER includes API keys, master passphrases, personal exam attempts, or test fixtures.
 */
export async function exportShareableBank(
  db: PrismaClient,
  opts: { approvedOnly?: boolean } = {}
): Promise<BankExportBundle> {
  await ensureSqlitePragmas(db);
  const approvedOnly = opts.approvedOnly ?? true;

  const versions = await db.questionVersion.findMany({
    where: {
      isTestFixture: false,
      ...(approvedOnly ? { status: "APPROVED" } : {}),
    },
    include: {
      question: true,
      evidences: true,
    },
    orderBy: [{ domainId: "asc" }, { taskId: "asc" }, { createdAt: "asc" }],
  });

  // Deduplicate to latest matching version per logical question
  const seen = new Set<string>();
  const exported: BankExportBundle["questions"] = [];

  for (const v of versions) {
    if (seen.has(v.questionId)) continue;
    seen.add(v.questionId);

    exported.push({
      externalKey: v.question.externalKey ?? v.questionId,
      version: v.version,
      status: v.status,
      content: {
        examCode: v.examCode as "SAA-C03",
        guideRevision: v.guideRevision,
        domainId: v.domainId as DomainId,
        taskId: v.taskId,
        topics: safeJsonParse<string[]>(v.topicsJson, []),
        awsServices: safeJsonParse<string[]>(v.awsServicesJson, []),
        requirementTags: safeJsonParse<string[]>(v.requirementTagsJson, []),
        misconceptionTags: safeJsonParse<string[]>(v.misconceptionTagsJson, []),
        difficulty: v.difficulty as "easy" | "medium" | "hard",
        type: v.type as "single" | "multiple",
        stem: v.stem,
        selectionCount: v.selectionCount,
        options: safeJsonParse<AnswerOption[]>(v.optionsJson, []),
        correctOptionIds: safeJsonParse<string[]>(v.correctOptionIdsJson, []),
        winningRationale: v.winningRationale,
        decidingRule: v.decidingRule,
        allowOptionShuffle: v.allowOptionShuffle,
      },
      evidences: v.evidences.map((e) => ({
        sourceTitle: e.sourceTitle,
        url: e.url,
        relevantFact: e.relevantFact,
        capturedAt: e.capturedAt.toISOString(),
        verifiedAt: e.verifiedAt?.toISOString() ?? null,
        verificationStatus: e.verificationStatus as EvidenceItem["verificationStatus"],
      })),
      approvedAt: v.approvedAt?.toISOString() ?? null,
      lastVerifiedAt: v.lastVerifiedAt?.toISOString() ?? null,
    });
  }

  return {
    schemaVersion: "1.0.0",
    examCode: EXAM_GUIDE_METADATA.examCode,
    guideRevision: EXAM_GUIDE_METADATA.guideRevision,
    exportedAt: new Date().toISOString(),
    approvedOnly,
    includesSecrets: false,
    questions: exported,
  };
}

/**
 * Import preview + commit for JSON bank bundles (Spec §15.1).
 * Security invariant: arbitrary JSON `status: "APPROVED"` flags NEVER cause auto-approval.
 * Imported items always land in HUMAN_REVIEW or DRAFT pending local human review.
 */
export async function importQuestionBankJson(
  db: PrismaClient,
  rawPayload: unknown,
  opts: { commit: boolean }
) {
  await ensureSqlitePragmas(db);

  const itemsArray = Array.isArray(rawPayload)
    ? rawPayload
    : typeof rawPayload === "object" &&
        rawPayload !== null &&
        Array.isArray((rawPayload as { questions?: unknown }).questions)
      ? (rawPayload as { questions: unknown[] }).questions
      : null;

  if (!itemsArray) {
    throw new AppHttpError(
      400,
      "INVALID_IMPORT_FORMAT",
      'Import JSON must be an array of questions or an object with a "questions" array.'
    );
  }

  const existingVersions = await db.questionVersion.findMany({
    where: { isTestFixture: false },
    select: { id: true, questionId: true, stem: true, contentHash: true },
  });
  const existingHashes = new Set(existingVersions.map((v) => v.contentHash));
  const existingExternalKeys = new Set(
    (
      await db.question.findMany({
        where: { externalKey: { not: null } },
        select: { externalKey: true },
      })
    )
      .map((q) => q.externalKey)
      .filter((k): k is string => Boolean(k))
  );

  const validItems: Array<{
    index: number;
    externalKey?: string;
    content: z.infer<typeof QuestionVersionContentSchema>;
    evidences: EvidenceItem[];
    isDuplicate: boolean;
  }> = [];
  const errors: Array<{ index: number; message: string }> = [];
  let duplicateCount = 0;

  for (let i = 0; i < itemsArray.length; i += 1) {
    const rawItem = itemsArray[i] as Record<string, unknown> | null;
    if (!rawItem || typeof rawItem !== "object") {
      errors.push({ index: i, message: "Item must be a JSON object." });
      continue;
    }

    const contentCandidate =
      rawItem.content && typeof rawItem.content === "object" ? rawItem.content : rawItem;
    const parsedContent = QuestionVersionContentSchema.safeParse(contentCandidate);
    if (!parsedContent.success) {
      errors.push({
        index: i,
        message: parsedContent.error.issues
          .map((iss) => `${iss.path.join(".")}: ${iss.message}`)
          .join("; "),
      });
      continue;
    }

    const rawEvidences = Array.isArray(rawItem.evidences)
      ? rawItem.evidences
      : Array.isArray(rawItem.evidence)
        ? rawItem.evidence
        : [];
    const parsedEvidences: EvidenceItem[] = [];
    for (const ev of rawEvidences) {
      const evParsed = EvidenceSchema.safeParse(ev);
      if (evParsed.success) parsedEvidences.push(evParsed.data);
    }

    const sanitizedContent = {
      ...parsedContent.data,
      stem: sanitizePlainText(parsedContent.data.stem),
      winningRationale: sanitizePlainText(parsedContent.data.winningRationale),
      decidingRule: sanitizePlainText(parsedContent.data.decidingRule),
      options: parsedContent.data.options.map((o) => ({
        id: o.id.trim(),
        text: sanitizePlainText(o.text),
        explanation: sanitizePlainText(o.explanation),
      })),
    };

    const hash = computeContentHash(sanitizedContent);
    const extKey =
      typeof rawItem.externalKey === "string" && rawItem.externalKey.trim().length > 0
        ? rawItem.externalKey.trim()
        : undefined;

    const nearDupes = findNearDuplicates(
      sanitizedContent.stem,
      existingVersions.map((v) => ({
        questionId: v.questionId,
        questionVersionId: v.id,
        stem: v.stem,
      })),
      { threshold: 0.8 }
    );

    const isDuplicate =
      existingHashes.has(hash) ||
      (extKey !== undefined && existingExternalKeys.has(extKey)) ||
      nearDupes.length > 0;

    if (isDuplicate) {
      duplicateCount += 1;
    }

    validItems.push({
      index: i,
      externalKey: extKey && !existingExternalKeys.has(extKey) ? extKey : undefined,
      content: sanitizedContent,
      evidences: parsedEvidences,
      isDuplicate,
    });
  }

  let importedCount = 0;
  if (opts.commit) {
    for (const item of validItems) {
      if (item.isDuplicate) continue;
      await createQuestionDraft(db, {
        externalKey: item.externalKey,
        content: item.content,
        evidences: item.evidences,
        authoredBy: { kind: "human", note: "Imported via JSON (pending human review)" },
        initialStatus: "HUMAN_REVIEW",
      });
      importedCount += 1;
    }
  }

  return {
    committed: opts.commit,
    totalProvided: itemsArray.length,
    validCount: validItems.length,
    duplicateCount,
    errorCount: errors.length,
    importedCount,
    errors: errors.slice(0, 25),
    note: "Imported questions always enter HUMAN_REVIEW and require explicit human approval before exam eligibility.",
  };
}
