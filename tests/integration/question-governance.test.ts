import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approveQuestionVersion,
  createNewQuestionVersion,
  createQuestionDraft,
  exportShareableBank,
  importQuestionBankJson,
  quarantineQuestionVersion,
  rejectQuestionVersion,
} from "@/server/questions/service";
import { findNearDuplicates } from "@/server/questions/duplicate";

const TEST_DB_PATH = path.resolve(process.cwd(), ".local-data", "vitest-m2-governance.db");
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

const SAMPLE_CONTENT = {
  examCode: "SAA-C03" as const,
  guideRevision: "1.1",
  domainId: "D1" as const,
  taskId: "1.1",
  topics: ["iam"],
  awsServices: ["IAM", "EC2"],
  requirementTags: ["least-privilege"],
  misconceptionTags: ["static-keys"],
  difficulty: "medium" as const,
  type: "single" as const,
  stem: "A security team prohibits storing static AWS credentials on Amazon EC2 instances that must read from an encrypted Amazon S3 bucket. Which design satisfies this requirement?",
  selectionCount: 1,
  options: [
    {
      id: "o1",
      text: "Attach a least-privilege IAM role via an EC2 instance profile.",
      explanation: "Correct: delivers temporary STS credentials automatically via IMDSv2.",
    },
    {
      id: "o2",
      text: "Store IAM user access keys in /etc/profile on the EC2 instance.",
      explanation: "Incorrect: stores long-lived static credentials on disk.",
    },
    {
      id: "o3",
      text: "Open the S3 bucket to public read access.",
      explanation: "Incorrect: violates least-privilege access controls.",
    },
    {
      id: "o4",
      text: "Share root account credentials across instances.",
      explanation: "Incorrect: root credentials must never be used for workloads.",
    },
  ],
  correctOptionIds: ["o1"],
  winningRationale: "IAM roles provide short-lived temporary credentials scoped to the bucket.",
  decidingRule: "Use IAM instance profiles instead of static IAM user keys on EC2.",
  allowOptionShuffle: true,
};

describe("M2 Question Governance, Immutable Versioning & Import/Export", () => {
  it("blocks approval without evidence, allows approval with evidence, and preserves immutable history on edit", async () => {
    const withoutEvidence = await createQuestionDraft(db, {
      content: SAMPLE_CONTENT,
      evidences: [],
      authoredBy: { kind: "human" },
    });

    expect(withoutEvidence.versions[0]!.status).toBe("SCHEMA_VALID");

    // Approval must fail when evidence is missing
    await expect(
      approveQuestionVersion(db, withoutEvidence.id, {
        rationale: "Attempting approval without citation",
      })
    ).rejects.toMatchObject({ code: "APPROVAL_GATE_FAILED", status: 422 });

    // Edit creates immutable v2 with evidence
    const withV2 = await createNewQuestionVersion(db, withoutEvidence.id, {
      content: {
        ...SAMPLE_CONTENT,
        stem: `${SAMPLE_CONTENT.stem} Ensure minimal operational overhead.`,
      },
      evidences: [
        {
          sourceTitle: "IAM roles for Amazon EC2",
          url: "https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/iam-roles-for-amazon-ec2.html",
          relevantFact: "Instance profiles pass temporary credentials to EC2 instances.",
          verificationStatus: "reachable",
        },
      ],
      notes: "Added official AWS citation",
    });

    expect(withV2.versions).toHaveLength(2);
    expect(withV2.versions[0]!.version).toBe(2);
    expect(withV2.versions[1]!.version).toBe(1);
    expect(withV2.versions[1]!.content.stem).toBe(SAMPLE_CONTENT.stem); // v1 immutable!

    // Approve v2
    const approved = await approveQuestionVersion(db, withoutEvidence.id, {
      rationale: "Checked against AWS EC2 IAM roles documentation.",
    });
    expect(approved.versions[0]!.status).toBe("APPROVED");
    expect(approved.versions[0]!.approvedAt).not.toBeNull();

    // Editing an APPROVED question creates v3 in HUMAN_REVIEW without mutating v2
    const v3 = await createNewQuestionVersion(db, withoutEvidence.id, {
      content: {
        ...SAMPLE_CONTENT,
        stem: `${SAMPLE_CONTENT.stem} Clarified IMDSv2 constraint.`,
      },
      evidences: [
        {
          sourceTitle: "IAM roles for Amazon EC2",
          url: "https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/iam-roles-for-amazon-ec2.html",
          relevantFact: "IMDSv2 uses session-oriented requests for instance metadata.",
          verificationStatus: "reachable",
        },
      ],
    });
    expect(v3.versions).toHaveLength(3);
    expect(v3.versions[0]!.version).toBe(3);
    expect(v3.versions[0]!.status).toBe("HUMAN_REVIEW");
    expect(v3.versions[1]!.status).toBe("APPROVED"); // v2 untouched until v3 is approved

    // Approving v3 deprecates v2
    const approvedV3 = await approveQuestionVersion(db, withoutEvidence.id, {
      rationale: "Approved v3 revision.",
    });
    expect(approvedV3.versions[0]!.status).toBe("APPROVED");
    expect(approvedV3.versions[1]!.status).toBe("DEPRECATED");

    // Export sanitized bank excludes secrets and includes approved v3
    const exported = await exportShareableBank(db, { approvedOnly: true });
    expect(exported.includesSecrets).toBe(false);
    expect(exported.questions).toHaveLength(1);
    expect(exported.questions[0]!.version).toBe(3);

    // Quarantine removes approved question from future eligibility
    const quarantined = await quarantineQuestionVersion(db, withoutEvidence.id, {
      reason: "Service behavior under review",
    });
    expect(quarantined.versions[0]!.status).toBe("QUARANTINED");
  });

  it("never auto-approves imported JSON, sanitizes HTML injection, and detects duplicates", async () => {
    const maliciousImport = {
      questions: [
        {
          externalKey: "import-xss-001",
          status: "APPROVED", // MUST BE IGNORED!
          content: {
            ...SAMPLE_CONTENT,
            domainId: "D4",
            taskId: "4.4",
            stem: "<script>alert('xss')</script><b>A company</b> transfers terabytes from private subnets to S3 over a NAT Gateway and wants to reduce data processing costs.",
          },
          evidences: [
            {
              sourceTitle: "Gateway VPC Endpoints",
              url: "https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html",
              relevantFact: "Gateway endpoints for S3 incur no hourly or data processing fees.",
              verificationStatus: "unverified",
            },
          ],
        },
      ],
    };

    const preview = await importQuestionBankJson(db, maliciousImport, { commit: false });
    expect(preview.validCount).toBe(1);
    expect(preview.importedCount).toBe(0);

    const committed = await importQuestionBankJson(db, maliciousImport, { commit: true });
    expect(committed.importedCount).toBe(1);

    const saved = await db.question.findUnique({
      where: { externalKey: "import-xss-001" },
      include: { versions: true },
    });
    expect(saved).not.toBeNull();
    expect(saved!.versions[0]!.status).toBe("HUMAN_REVIEW"); // NEVER auto-approved!
    expect(saved!.versions[0]!.stem).not.toContain("<script>");
    expect(saved!.versions[0]!.stem).not.toContain("<b>");

    // Re-importing same bundle flags duplicate
    const secondImport = await importQuestionBankJson(db, maliciousImport, { commit: true });
    expect(secondImport.duplicateCount).toBe(1);
    expect(secondImport.importedCount).toBe(0);

    // Rejecting a draft is terminal
    const rejected = await rejectQuestionVersion(db, saved!.id, {
      reason: "Duplicate topic",
    });
    expect(rejected.versions[0]!.status).toBe("REJECTED");
  });

  it("detects near-duplicate question stems using normalized word n-grams", () => {
    const matches = findNearDuplicates(
      "A company runs EC2 instances in private subnets transferring terabytes to Amazon S3 through a NAT Gateway and wants to minimize costs.",
      [
        {
          questionId: "q1",
          questionVersionId: "qv1",
          stem: "A company runs EC2 instances in private subnets transferring terabytes to Amazon S3 through a NAT Gateway and wants to cut network costs.",
        },
        {
          questionId: "q2",
          questionVersionId: "qv2",
          stem: "A database administrator needs synchronous multi-AZ failover for PostgreSQL.",
        },
      ],
      { threshold: 0.5 }
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]!.questionId).toBe("q1");
    expect(matches[0]!.similarity).toBeGreaterThan(0.6);
  });
});
