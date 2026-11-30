import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createStudySet,
  getGuidedTutorGuidance,
  getLearningAnalytics,
  submitStudyAttempt,
} from "@/server/study/service";
import {
  createSanitizedBackup,
  restoreSanitizedBackup,
} from "@/server/backup/service";
import { saveProviderCredential } from "@/server/ai/service";
import {
  getUnlockedMasterKeyByToken,
  unlockAdminVault,
} from "@/server/secrets/session";

const TEST_DB_PATH = path.resolve(process.cwd(), ".local-data", "vitest-m5-m6.db");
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
  execSync("npx tsx prisma/seed.ts", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });
  db = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
});

afterAll(async () => {
  if (db) await db.$disconnect();
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }
});

describe("M5 Study Mode, Guided Reasoning & Analytics + M6 Sanitized Backup/Restore", () => {
  it("supports on-the-spot Study Mode with full per-option explanations and unseen-vs-repeat analytics", async () => {
    const studySet = await createStudySet(db, {
      domainId: "ALL",
      difficulty: "ALL",
      filter: "all",
      count: 6,
      allowDemoDraftsFallback: true,
    });

    expect(studySet.usingDemoDrafts).toBe(true);
    expect(studySet.items.length).toBeGreaterThanOrEqual(4);

    const first = studySet.items[0]!;
    // First attempt: intentionally pick a wrong option (index 1)
    const firstAttempt = await submitStudyAttempt(db, {
      questionVersionId: first.questionVersionId,
      selectedOptionIds: [first.options[1]!.id],
      confidence: 2,
      timeSpentSeconds: 45,
    });

    expect(firstAttempt.isFirstAttempt).toBe(true);
    expect(firstAttempt.isCorrect).toBe(false);
    expect(firstAttempt.options.every((o) => o.explanation.length > 0)).toBe(true);
    expect(firstAttempt.winningRationale.length).toBeGreaterThan(0);
    expect(firstAttempt.decidingRule.length).toBeGreaterThan(0);

    // Repeat attempt: now pick correct option
    const repeatAttempt = await submitStudyAttempt(db, {
      questionVersionId: first.questionVersionId,
      selectedOptionIds: firstAttempt.correctOptionIds,
      confidence: 3,
      timeSpentSeconds: 20,
    });
    expect(repeatAttempt.isFirstAttempt).toBe(false);
    expect(repeatAttempt.isCorrect).toBe(true);

    // Offline Guided Reasoning works with zero API keys
    const hint = await getGuidedTutorGuidance(
      db,
      {
        questionVersionId: first.questionVersionId,
        selectedOptionIds: [],
        stage: "hint",
      },
      null
    );
    expect(hint.source).toBe("offline_static");
    expect(hint.guidance.length).toBeGreaterThan(10);

    // Analytics separates unseen (0/1) vs repeat (1/1) accurately!
    const analytics = await getLearningAnalytics(db);
    expect(analytics.noveltySplit.unseenTotal).toBe(1);
    expect(analytics.noveltySplit.unseenCorrect).toBe(0);
    expect(analytics.noveltySplit.repeatTotal).toBe(1);
    expect(analytics.noveltySplit.repeatCorrect).toBe(1);
    expect(analytics.readiness.status).toBe("insufficient_data");
    expect(analytics.weakestTasks.length).toBeGreaterThanOrEqual(1);
  });

  it("creates checksummed backup excluding secrets, rejects tampered backups, and restores historical integrity", async () => {
    // Store an encrypted API key first to verify backup NEVER includes it!
    const { token } = await unlockAdminVault(db, "BackupSecretPass123!");
    const key = getUnlockedMasterKeyByToken(token)!;
    const secretKey = "sk-must-never-appear-in-backup-9999";
    await saveProviderCredential(db, "openai", secretKey, key);

    const backup = await createSanitizedBackup(db);
    expect(backup.includesSecrets).toBe(false);
    const rawJson = JSON.stringify(backup);
    expect(rawJson).not.toContain(secretKey);
    expect(rawJson).not.toContain("encryptedPayloadJson");
    expect(rawJson).not.toContain("verifierCiphertextJson");

    // Tampered checksum MUST be rejected
    const tampered = {
      ...backup,
      checksumSha256: "0000000000000000000000000000000000000000000000000000000000000000",
    };
    await expect(restoreSanitizedBackup(db, tampered)).rejects.toMatchObject({
      status: 400,
      code: "INVALID_BACKUP_CHECKSUM",
    });

    // Clear study attempts, then restore backup and confirm study history returns intact!
    await db.studyAttempt.deleteMany();
    expect(await db.studyAttempt.count()).toBe(0);

    const restored = await restoreSanitizedBackup(db, backup);
    expect(restored.restoredStudyAttempts).toBe(2);
    expect(await db.studyAttempt.count()).toBe(2);

    // Provider credentials remain untouched after restore
    const credStillExists = await db.providerCredential.findUnique({
      where: { provider: "openai" },
    });
    expect(credStillExists).not.toBeNull();
  });
});
