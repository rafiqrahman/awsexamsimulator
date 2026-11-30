import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  cancelGenerationJob,
  enqueueGenerationJob,
  getGenerationJobDetail,
  processGenerationJob,
} from "@/server/jobs/generation-worker";
import { setCustomProviderFactory } from "@/server/ai/registry";
import {
  getUsageSummary,
  saveProviderCredential,
  setRoleModelAssignment,
} from "@/server/ai/service";
import { bulkApproveTechnicallyChecked } from "@/server/questions/service";
import {
  getUnlockedMasterKeyByToken,
  unlockAdminVault,
} from "@/server/secrets/session";
import { isAllowedAwsDocUrl } from "@/server/ai/review/reference-checker";
import type { LlmProvider, ProviderId } from "@/server/ai/types";

const TEST_DB_PATH = path.resolve(process.cwd(), ".local-data", "vitest-m4-generation.db");
const TEST_DB_URL = `file:${TEST_DB_PATH.replace(/\\/g, "/")}`;

let db: PrismaClient;
let masterKey: Buffer;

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
  db = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });

  const { token } = await unlockAdminVault(db, "M4VaultPassphrase!");
  masterKey = getUnlockedMasterKeyByToken(token)!;

  await saveProviderCredential(db, "openai", "sk-m4-openai-test-key-1111", masterKey);
  await saveProviderCredential(db, "gemini", "AIzaSyM4GeminiTestKey2222", masterKey);

  await setRoleModelAssignment(db, {
    role: "generator",
    provider: "openai",
    modelId: "gpt-mock-gen",
  });
  await setRoleModelAssignment(db, {
    role: "reviewer",
    provider: "gemini",
    modelId: "gemini-mock-rev",
  });

  await db.modelPriceCatalog.create({
    data: {
      provider: "openai",
      modelId: "gpt-mock-gen",
      inputPerMillionUsd: 2.0,
      outputPerMillionUsd: 8.0,
      isEstimate: true,
    },
  });
});

afterEach(() => {
  setCustomProviderFactory(undefined);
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

function buildValidDraft(domainId: string, taskId: string) {
  return {
    domainId,
    taskId,
    difficulty: "medium",
    type: "single",
    selectionCount: 1,
    stem: `An enterprise team designing an AWS solution for Task ${taskId} needs high availability across AZs with minimal operational overhead. Which option fits best?`,
    options: [
      {
        id: "opt-1",
        text: "Deploy managed Multi-AZ AWS architecture with automated failover.",
        explanation: "Correct: delivers automated Multi-AZ resilience with minimal ops.",
      },
      {
        id: "opt-2",
        text: "Use a single unmanaged EC2 instance with nightly manual snapshots.",
        explanation: "Incorrect: single point of failure.",
      },
      {
        id: "opt-3",
        text: "Store static IAM keys on EC2 instances.",
        explanation: "Incorrect: violates security best practices.",
      },
      {
        id: "opt-4",
        text: "Disable monitoring and failover checks.",
        explanation: "Incorrect: compromises resilience.",
      },
    ],
    correctOptionIds: ["opt-1"],
    winningRationale: "Managed Multi-AZ meets availability and minimal-ops goals.",
    decidingRule: "Use managed Multi-AZ services when automated failover is required.",
    awsServices: ["Amazon RDS"],
    requirementTags: ["high-availability"],
    misconceptionTags: ["single-az-vs-multi-az"],
    evidence: [
      {
        sourceTitle: "AWS SAA-C03 Guide",
        url: "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03.html",
        relevantFact: `Aligned to task ${taskId}.`,
      },
    ],
    requiresSourceVerification: true,
  };
}

describe("M4 Durable Generation Queue, Blind Cross-Provider Review & Reference Safety", () => {
  it("runs cross-provider generation + blind review without ever auto-approving, and records usage/cost audit", async () => {
    let sawAuthorKeyInBlindStage = false;

    setCustomProviderFactory((provider: ProviderId): LlmProvider => ({
      id: provider,
      async testCredential() {
        return { ok: true, message: "ok" };
      },
      async listModels() {
        return [];
      },
      async testModel() {
        return { ok: true, details: "ok" };
      },
      async generateStructured<T>(args: { schemaName: string; input: string }) {
        if (args.schemaName === "independent_review_blind") {
          // Verify blind reviewer NEVER receives author's answer key or explanations!
          if (args.input.includes("correctOptionIds") || args.input.includes("winningRationale")) {
            sawAuthorKeyInBlindStage = true;
          }
          return {
            data: {
              proposedCorrectOptionIds: ["opt-1"],
              confidence: "high",
              reasoningSummary: "Option 1 satisfies Multi-AZ + minimal ops.",
              ambiguityRisk: "low",
            } as unknown as T,
            usage: { inputTokens: 300, outputTokens: 80 },
          };
        }
        if (args.schemaName === "independent_review_compare") {
          return {
            data: {
              agreement: true,
              criticalErrors: [],
              sourceConcerns: [],
              ambiguityRisk: "low",
              recommendation: "technically_checked",
              notes: "Independent blind solve matched author answer.",
            } as unknown as T,
            usage: { inputTokens: 400, outputTokens: 90 },
          };
        }
        return {
          data: buildValidDraft("D2", "2.2") as unknown as T,
          usage: { inputTokens: 500, outputTokens: 250 },
        };
      },
    }));

    const queued = await enqueueGenerationJob(db, {
      idempotencyKey: "m4-cross-provider-1",
      count: 1,
      domainId: "D2",
      taskId: "2.2",
      difficulty: "medium",
      multiResponseRatio: 0,
      enableIndependentReview: true,
    });

    const finished = await processGenerationJob(db, queued.id, masterKey);
    expect(finished.status).toBe("COMPLETED");
    expect(finished.validCount).toBe(1);
    expect(finished.checkedCount).toBe(1);
    expect(sawAuthorKeyInBlindStage).toBe(false);

    // Draft MUST be TECHNICALLY_CHECKED — NEVER auto-APPROVED!
    const qId = finished.items[0]!.draftQuestionId!;
    const q = await db.question.findUniqueOrThrow({
      where: { id: qId },
      include: { versions: { include: { reviews: true } } },
    });
    expect(q.versions[0]!.status).toBe("TECHNICALLY_CHECKED");
    expect(q.versions[0]!.reviews[0]!.reviewerProvider).toBe("gemini");

    // Usage audit captures OpenAI estimated cost and Gemini unknown-pricing fallback
    const usage = await getUsageSummary(db);
    expect(usage.totals.calls).toBe(3); // generate + review_blind + review_compare
    expect(usage.totals.totalInputTokens).toBe(1200);
    expect(usage.totals.totalEstimatedCostUsd).toBeGreaterThan(0);
    expect(usage.totals.hasUnknownPricing).toBe(true);
  });

  it("escalates reviewer disagreement to HUMAN_REVIEW and repairs malformed generator output", async () => {
    let genCalls = 0;

    setCustomProviderFactory((provider: ProviderId): LlmProvider => ({
      id: provider,
      async testCredential() {
        return { ok: true, message: "ok" };
      },
      async listModels() {
        return [];
      },
      async testModel() {
        return { ok: true, details: "ok" };
      },
      async generateStructured<T>(args: { schemaName: string; input: string }) {
        if (args.schemaName === "saa_c03_draft_question") {
          genCalls += 1;
          if (genCalls === 1) {
            // Return schema-invalid draft on first attempt (missing options)
            return {
              data: { domainId: "D1", taskId: "1.1", stem: "short" } as unknown as T,
              usage: { inputTokens: 100, outputTokens: 20 },
            };
          }
          // Repair attempt returns valid draft
          return {
            data: buildValidDraft("D1", "1.1") as unknown as T,
            usage: { inputTokens: 200, outputTokens: 180 },
          };
        }
        if (args.schemaName === "independent_review_blind") {
          // Blind reviewer disagrees and selects opt-2!
          return {
            data: {
              proposedCorrectOptionIds: ["opt-2"],
              confidence: "medium",
              reasoningSummary: "Disagreed with author.",
              ambiguityRisk: "high",
            } as unknown as T,
            usage: { inputTokens: 150, outputTokens: 50 },
          };
        }
        return {
          data: {
            agreement: false,
            criticalErrors: ["Ambiguous constraint between opt-1 and opt-2"],
            sourceConcerns: [],
            ambiguityRisk: "high",
            recommendation: "needs_human_review",
            notes: "Escalated for human review.",
          } as unknown as T,
          usage: { inputTokens: 200, outputTokens: 60 },
        };
      },
    }));

    const job = await enqueueGenerationJob(db, {
      idempotencyKey: "m4-repair-and-conflict",
      count: 1,
      domainId: "D1",
      taskId: "1.1",
      difficulty: "medium",
      multiResponseRatio: 0,
      enableIndependentReview: true,
    });

    const finished = await processGenerationJob(db, job.id, masterKey);
    expect(genCalls).toBe(2); // initial malformed + repair succeeded!
    expect(finished.validCount).toBe(1);
    expect(finished.checkedCount).toBe(0); // conflict prevented TECHNICALLY_CHECKED!

    const q = await db.question.findUniqueOrThrow({
      where: { id: finished.items[0]!.draftQuestionId! },
      include: { versions: { include: { reviews: true } } },
    });
    expect(q.versions[0]!.status).toBe("HUMAN_REVIEW");
    expect(q.versions[0]!.reviews[0]!.decision).toBe("escalated");
  });

  it("supports durable cancellation without calling providers and blocks non-AWS URLs in reference checker", async () => {
    const job = await enqueueGenerationJob(db, {
      idempotencyKey: "m4-cancel-test",
      count: 3,
      domainId: "ALL",
      difficulty: "mixed",
      multiResponseRatio: 0,
      enableIndependentReview: false,
    });

    const cancelled = await cancelGenerationJob(db, job.id);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.items.every((i) => i.status === "CANCELLED")).toBe(true);

    const detail = await getGenerationJobDetail(db, job.id);
    expect(detail.status).toBe("CANCELLED");

    // SSRF allowlist verification
    expect(
      isAllowedAwsDocUrl("https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html")
    ).toBe(true);
    expect(isAllowedAwsDocUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isAllowedAwsDocUrl("https://evil.example.com/aws")).toBe(false);
  });

  it("supports opt-in autoApproveChecked ONLY on 100% blind review agreement and supports bulkApproveTechnicallyChecked", async () => {
    // 1. Bulk approve the TECHNICALLY_CHECKED item from test #1 (while HUMAN_REVIEW conflict from test #2 stays unapproved)
    const bulk = await bulkApproveTechnicallyChecked(db);
    expect(bulk.approvedCount).toBe(1);

    // 2. Opt-in autoApproveChecked: true promotes 100%-agreement draft immediately to APPROVED
    setCustomProviderFactory((provider: ProviderId): LlmProvider => ({
      id: provider,
      async testCredential() {
        return { ok: true, message: "ok" };
      },
      async listModels() {
        return [];
      },
      async testModel() {
        return { ok: true, details: "ok" };
      },
      async generateStructured<T>(args: { schemaName: string; input: string }) {
        if (args.schemaName === "independent_review_blind") {
          return {
            data: {
              proposedCorrectOptionIds: ["opt-1"],
              confidence: "high",
              reasoningSummary: "Agreed blindly.",
              ambiguityRisk: "low",
            } as unknown as T,
            usage: { inputTokens: 100, outputTokens: 30 },
          };
        }
        if (args.schemaName === "independent_review_compare") {
          return {
            data: {
              agreement: true,
              criticalErrors: [],
              sourceConcerns: [],
              ambiguityRisk: "low",
              recommendation: "technically_checked",
              notes: "Matched blindly with zero critical errors.",
            } as unknown as T,
            usage: { inputTokens: 120, outputTokens: 40 },
          };
        }
        return {
          data: buildValidDraft("D3", "3.1") as unknown as T,
          usage: { inputTokens: 200, outputTokens: 150 },
        };
      },
    }));

    const autoJob = await enqueueGenerationJob(db, {
      idempotencyKey: "m4-auto-approve-checked-1",
      count: 1,
      domainId: "D3",
      taskId: "3.1",
      difficulty: "medium",
      multiResponseRatio: 0,
      enableIndependentReview: true,
      autoApproveChecked: true,
    });

    const autoDone = await processGenerationJob(db, autoJob.id, masterKey);
    const autoQ = await db.question.findUniqueOrThrow({
      where: { id: autoDone.items[0]!.draftQuestionId! },
      include: { versions: true },
    });
    expect(autoQ.versions[0]!.status).toBe("APPROVED");

    // 3. With reviewer disagreement, autoApproveChecked MUST STILL refuse to approve
    setCustomProviderFactory((provider: ProviderId): LlmProvider => ({
      id: provider,
      async testCredential() {
        return { ok: true, message: "ok" };
      },
      async listModels() {
        return [];
      },
      async testModel() {
        return { ok: true, details: "ok" };
      },
      async generateStructured<T>(args: { schemaName: string; input: string }) {
        if (args.schemaName === "independent_review_blind") {
          return {
            data: {
              proposedCorrectOptionIds: ["opt-3"], // disagrees!
              confidence: "low",
              reasoningSummary: "Disagreed.",
              ambiguityRisk: "high",
            } as unknown as T,
            usage: { inputTokens: 100, outputTokens: 30 },
          };
        }
        if (args.schemaName === "independent_review_compare") {
          return {
            data: {
              agreement: false,
              criticalErrors: ["Disagreement"],
              sourceConcerns: [],
              ambiguityRisk: "high",
              recommendation: "needs_human_review",
              notes: "Needs review.",
            } as unknown as T,
            usage: { inputTokens: 120, outputTokens: 40 },
          };
        }
        return {
          data: buildValidDraft("D4", "4.1") as unknown as T,
          usage: { inputTokens: 200, outputTokens: 150 },
        };
      },
    }));

    const conflictJob = await enqueueGenerationJob(db, {
      idempotencyKey: "m4-auto-approve-conflict-blocked",
      count: 1,
      domainId: "D4",
      taskId: "4.1",
      difficulty: "medium",
      multiResponseRatio: 0,
      enableIndependentReview: true,
      autoApproveChecked: true,
    });
    const conflictDone = await processGenerationJob(db, conflictJob.id, masterKey);
    const conflictQ = await db.question.findUniqueOrThrow({
      where: { id: conflictDone.items[0]!.draftQuestionId! },
      include: { versions: true },
    });
    expect(conflictQ.versions[0]!.status).toBe("HUMAN_REVIEW");
  });
});
