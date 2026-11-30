import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ensureSqlitePragmas } from "@/server/db/client";
import { AppHttpError } from "@/server/http/errors";

export const BACKUP_SCHEMA_VERSION = "1.0.0";

export interface SanitizedBackupPayload {
  appConfig: unknown[];
  sourceDocuments: unknown[];
  questions: unknown[];
  questionVersions: unknown[];
  questionEvidences: unknown[];
  questionReviews: unknown[];
  questionIssues: unknown[];
  examSessions: unknown[];
  examSessionItems: unknown[];
  examAnswers: unknown[];
  examResults: unknown[];
  studyAttempts: unknown[];
  learningMastery: unknown[];
}

export interface SanitizedBackupBundle {
  schemaVersion: string;
  exportedAt: string;
  includesSecrets: false;
  checksumSha256: string;
  data: SanitizedBackupPayload;
}

function computePayloadChecksum(data: SanitizedBackupPayload): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(data))
    .digest("hex");
}

/**
 * Exports a sanitized, checksummed backup of learning data, question versions, and historical results.
 * Explicitly EXCLUDES VaultConfig, ProviderCredential, master passphrases, and derived keys (Spec §15.2).
 */
export async function createSanitizedBackup(
  db: PrismaClient
): Promise<SanitizedBackupBundle> {
  await ensureSqlitePragmas(db);

  const [
    appConfig,
    sourceDocuments,
    questions,
    questionVersions,
    questionEvidences,
    questionReviews,
    questionIssues,
    examSessions,
    examSessionItems,
    examAnswers,
    examResults,
    studyAttempts,
    learningMastery,
  ] = await Promise.all([
    db.appConfig.findMany(),
    db.sourceDocument.findMany(),
    db.question.findMany({ where: { isTestFixture: false } }),
    db.questionVersion.findMany({ where: { isTestFixture: false } }),
    db.questionEvidence.findMany({
      where: { questionVersion: { isTestFixture: false } },
    }),
    db.questionReview.findMany({
      where: { questionVersion: { isTestFixture: false } },
    }),
    db.questionIssue.findMany({ where: { question: { isTestFixture: false } } }),
    db.examSession.findMany({ where: { useTestFixtures: false } }),
    db.examSessionItem.findMany({ where: { session: { useTestFixtures: false } } }),
    db.examAnswer.findMany({ where: { session: { useTestFixtures: false } } }),
    db.examResult.findMany({ where: { session: { useTestFixtures: false } } }),
    db.studyAttempt.findMany({
      where: { questionVersion: { isTestFixture: false } },
    }),
    db.learningMastery.findMany(),
  ]);

  const data: SanitizedBackupPayload = {
    appConfig,
    sourceDocuments,
    questions,
    questionVersions,
    questionEvidences,
    questionReviews,
    questionIssues,
    examSessions,
    examSessionItems,
    examAnswers,
    examResults,
    studyAttempts,
    learningMastery,
  };

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    includesSecrets: false,
    checksumSha256: computePayloadChecksum(data),
    data,
  };
}

/**
 * Verifies schema compatibility + SHA-256 checksum, then restores non-secret question & history tables
 * atomically without touching encrypted provider credentials (Spec §15.2 & §17.2).
 */
export async function restoreSanitizedBackup(
  db: PrismaClient,
  rawBundle: unknown
): Promise<{
  restoredQuestions: number;
  restoredExamSessions: number;
  restoredStudyAttempts: number;
}> {
  await ensureSqlitePragmas(db);

  if (!rawBundle || typeof rawBundle !== "object") {
    throw new AppHttpError(400, "INVALID_BACKUP", "Backup payload must be a JSON object.");
  }

  const bundle = rawBundle as Partial<SanitizedBackupBundle>;
  if (bundle.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new AppHttpError(
      400,
      "INCOMPATIBLE_BACKUP_SCHEMA",
      `Unsupported backup schema version "${String(bundle.schemaVersion)}". Expected "${BACKUP_SCHEMA_VERSION}".`
    );
  }
  if (!bundle.data || typeof bundle.checksumSha256 !== "string") {
    throw new AppHttpError(400, "INVALID_BACKUP", "Backup missing data or checksum.");
  }

  const expected = computePayloadChecksum(bundle.data);
  if (expected !== bundle.checksumSha256) {
    throw new AppHttpError(
      400,
      "INVALID_BACKUP_CHECKSUM",
      "Backup SHA-256 checksum mismatch. File may be corrupted or modified."
    );
  }

  const d = bundle.data;

  await db.$transaction(async (tx) => {
    // Clear only non-fixture, non-secret domain tables in safe FK order
    await tx.studyAttempt.deleteMany();
    await tx.examResult.deleteMany();
    await tx.examAnswer.deleteMany();
    await tx.examEvent.deleteMany();
    await tx.examSessionItem.deleteMany();
    await tx.examSession.deleteMany();
    await tx.questionReview.deleteMany();
    await tx.questionEvidence.deleteMany();
    await tx.questionIssue.deleteMany();
    await tx.questionVersion.deleteMany();
    await tx.question.deleteMany();
    await tx.sourceDocument.deleteMany();
    await tx.learningMastery.deleteMany();

    for (const row of d.sourceDocuments as Array<Record<string, unknown>>) {
      await tx.sourceDocument.create({ data: row as never });
    }
    for (const row of d.questions as Array<Record<string, unknown>>) {
      await tx.question.create({ data: row as never });
    }
    for (const row of d.questionVersions as Array<Record<string, unknown>>) {
      await tx.questionVersion.create({ data: row as never });
    }
    for (const row of d.questionEvidences as Array<Record<string, unknown>>) {
      await tx.questionEvidence.create({ data: row as never });
    }
    for (const row of d.questionReviews as Array<Record<string, unknown>>) {
      await tx.questionReview.create({ data: row as never });
    }
    for (const row of d.questionIssues as Array<Record<string, unknown>>) {
      await tx.questionIssue.create({ data: row as never });
    }
    for (const row of d.examSessions as Array<Record<string, unknown>>) {
      await tx.examSession.create({ data: row as never });
    }
    for (const row of d.examSessionItems as Array<Record<string, unknown>>) {
      await tx.examSessionItem.create({ data: row as never });
    }
    for (const row of d.examAnswers as Array<Record<string, unknown>>) {
      await tx.examAnswer.create({ data: row as never });
    }
    for (const row of d.examResults as Array<Record<string, unknown>>) {
      await tx.examResult.create({ data: row as never });
    }
    for (const row of d.studyAttempts as Array<Record<string, unknown>>) {
      await tx.studyAttempt.create({ data: row as never });
    }
    for (const row of d.learningMastery as Array<Record<string, unknown>>) {
      await tx.learningMastery.create({ data: row as never });
    }
  });

  return {
    restoredQuestions: d.questions.length,
    restoredExamSessions: d.examSessions.length,
    restoredStudyAttempts: d.studyAttempts.length,
  };
}
