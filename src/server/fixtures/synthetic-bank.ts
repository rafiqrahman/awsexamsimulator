import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
  DOMAIN_TASKS,
  DOMAINS,
  EXAM_GUIDE_METADATA,
  type DomainId,
} from "@/lib/exam/blueprint";
import type { AnswerOption, Difficulty, QuestionType } from "@/lib/schemas/question";

export interface SyntheticFixtureSpec {
  externalKey: string;
  domainId: DomainId;
  taskId: string;
  difficulty: Difficulty;
  type: QuestionType;
  selectionCount: number;
  stem: string;
  options: AnswerOption[];
  correctOptionIds: string[];
  winningRationale: string;
  decidingRule: string;
  awsServices: string[];
  requirementTags: string[];
  misconceptionTags: string[];
  evidenceUrl: string;
  evidenceTitle: string;
  evidenceFact: string;
}

const DOMAIN_COUNTS: Record<DomainId, number> = {
  D1: 24,
  D2: 20,
  D3: 20,
  D4: 16,
};

const DIFFICULTIES: readonly Difficulty[] = ["easy", "medium", "medium", "hard"];

const DOMAIN_SCENARIO_THEMES: Record<
  DomainId,
  Array<{
    services: string[];
    constraint: string;
    requirementTag: string;
    misconceptionTag: string;
    correctSummary: string;
    distractors: [string, string, string, string];
    rule: string;
  }>
> = {
  D1: [
    {
      services: ["IAM Roles", "AWS STS", "Amazon EC2"],
      constraint: "least-privilege temporary credentials without static keys on instances",
      requirementTag: "least-privilege",
      misconceptionTag: "static-iam-keys-on-ec2",
      correctSummary:
        "Attach an IAM instance profile with scoped least-privilege permissions so EC2 retrieves temporary STS credentials automatically",
      distractors: [
        "Store an IAM user access key in an environment file on the instance root volume",
        "Attach AdministratorAccess to a shared IAM group and distribute credentials",
        "Disable IMDS and hardcode root account credentials in user data",
        "Use a public S3 bucket policy with Principal: '*' to avoid IAM configuration",
      ],
      rule: "Use IAM roles and instance profiles for AWS compute workloads rather than long-lived static credentials.",
    },
    {
      services: ["AWS KMS", "Amazon S3", "VPC Gateway Endpoint"],
      constraint: "audit-logged customer-managed encryption keys and private network path",
      requirementTag: "encryption-at-rest",
      misconceptionTag: "sse-s3-vs-sse-kms",
      correctSummary:
        "Use SSE-KMS with a customer-managed key (CMK) and key policy auditing alongside a VPC Gateway Endpoint for S3",
      distractors: [
        "Use SSE-S3 default encryption and route all traffic through an Internet Gateway",
        "Store plaintext objects in S3 and rely solely on TLS during upload",
        "Encrypt objects with a hardcoded client password shared across all teams",
        "Disable CloudTrail KMS logging to reduce storage charges",
      ],
      rule: "Choose SSE-KMS with customer-managed keys when key policy control, rotation governance, and CloudTrail usage auditing are required.",
    },
    {
      services: ["Security Groups", "Network ACLs", "AWS WAF"],
      constraint: "stateful instance-level allow rules plus Layer 7 HTTP attack filtering",
      requirementTag: "network-defense",
      misconceptionTag: "sg-vs-nacl-statefulness",
      correctSummary:
        "Configure stateful Security Groups on application instances and attach AWS WAF to the Application Load Balancer",
      distractors: [
        "Rely exclusively on stateless Network ACLs to inspect HTTP SQL injection payloads",
        "Add explicit deny rules inside Security Groups to block individual malicious IPs",
        "Open 0.0.0.0/0 on all TCP ports in Security Groups and filter inside the OS only",
        "Replace the ALB with a Network Load Balancer to gain native WAF SQLi rules",
      ],
      rule: "Security Groups are stateful allow-only firewalls at the ENI level; AWS WAF filters Layer 7 HTTP/HTTPS traffic.",
    },
  ],
  D2: [
    {
      services: ["Amazon SQS", "Amazon EC2 Auto Scaling", "Application Load Balancer"],
      constraint: "decouple bursty traffic spikes with zero message loss during downstream maintenance",
      requirementTag: "loose-coupling",
      misconceptionTag: "sync-vs-async-decoupling",
      correctSummary:
        "Buffer incoming jobs in Amazon SQS and scale worker instances based on queue depth metrics",
      distractors: [
        "Send synchronous HTTP requests directly from web servers to worker instances",
        "Store pending jobs in local EC2 instance store memory on each web node",
        "Increase ALB idle timeout to 1 hour and drop connections when workers restart",
        "Use a single oversized EC2 instance in one Availability Zone without Auto Scaling",
      ],
      rule: "Introduce Amazon SQS between producers and consumers to absorb traffic bursts and decouple availability.",
    },
    {
      services: ["Amazon RDS Multi-AZ", "Route 53", "Amazon S3 Cross-Region Replication"],
      constraint: "automated database failover across Availability Zones with minimal operational overhead",
      requirementTag: "high-availability",
      misconceptionTag: "multi-az-vs-read-replica",
      correctSummary:
        "Enable Amazon RDS Multi-AZ deployment for synchronous standby replication and automatic DNS failover",
      distractors: [
        "Create a same-Region asynchronous read replica and rely on automatic write failover",
        "Take nightly manual DB snapshots and restore them when an AZ outage occurs",
        "Run a self-managed database on a single EC2 instance with an EBS gp3 volume",
        "Use Amazon ElastiCache as the sole durable primary system of record",
      ],
      rule: "RDS Multi-AZ provides synchronous replication and automated failover for high availability; Read Replicas primarily scale reads.",
    },
  ],
  D3: [
    {
      services: ["Amazon CloudFront", "Amazon S3", "Origin Access Control"],
      constraint: "lowest global read latency for static media while keeping the origin bucket private",
      requirementTag: "low-latency",
      misconceptionTag: "s3-transfer-accel-vs-cloudfront",
      correctSummary:
        "Serve content globally through Amazon CloudFront backed by a private S3 bucket restricted with Origin Access Control (OAC)",
      distractors: [
        "Enable S3 static website hosting publicly in a single Region without edge caching",
        "Deploy NAT Gateways in every Region to proxy downloads from S3",
        "Replicate objects to EBS volumes attached to EC2 web servers in one AZ",
        "Use AWS Direct Connect for anonymous public internet consumers",
      ],
      rule: "Use Amazon CloudFront with Origin Access Control to cache static assets at edge locations while keeping S3 buckets private.",
    },
    {
      services: ["Amazon DynamoDB", "DynamoDB Accelerator (DAX)", "Amazon Aurora"],
      constraint: "microsecond read latency for read-heavy key-value lookups with minimal code changes",
      requirementTag: "database-performance",
      misconceptionTag: "dax-vs-elasticache-api",
      correctSummary:
        "Place DynamoDB Accelerator (DAX) in front of DynamoDB to cache frequent item reads with API compatibility",
      distractors: [
        "Migrate the key-value workload to Amazon S3 Glacier Flexible Retrieval",
        "Switch DynamoDB to eventual consistency while disabling all indexes",
        "Run nightly AWS Glue ETL jobs to pre-copy items into Amazon Athena",
        "Replace DynamoDB with a single-AZ t3.micro RDS instance",
      ],
      rule: "DAX provides a DynamoDB API-compatible in-memory cache for microsecond read-heavy workloads.",
    },
    {
      services: ["Amazon EFS", "Amazon FSx", "Amazon EBS"],
      constraint: "shared POSIX file storage concurrently mounted across EC2 Linux instances in multiple AZs",
      requirementTag: "shared-storage",
      misconceptionTag: "ebs-multi-attach-vs-efs",
      correctSummary:
        "Create an Amazon EFS file system with mount targets in each Availability Zone for concurrent POSIX access",
      distractors: [
        "Attach a single standard EBS gp3 volume simultaneously to instances across three AZs",
        "Use EC2 instance store NVMe volumes to share mutable files across Auto Scaling groups",
        "Mount an S3 Glacier Deep Archive vault directly as a POSIX filesystem",
        "Copy files manually via SCP cron jobs between instances every 15 minutes",
      ],
      rule: "Use Amazon EFS for multi-AZ, concurrently mounted POSIX file storage on Linux workloads.",
    },
  ],
  D4: [
    {
      services: ["Amazon S3 Intelligent-Tiering", "S3 Lifecycle", "S3 Glacier Deep Archive"],
      constraint: "minimize storage cost for unpredictable access patterns without retrieval fees or ops overhead",
      requirementTag: "storage-cost",
      misconceptionTag: "standard-ia-vs-intelligent-tiering",
      correctSummary:
        "Store objects with unpredictable access patterns in S3 Intelligent-Tiering and transition long-term compliance archives via S3 Lifecycle rules",
      distractors: [
        "Keep all infrequently accessed and archival data indefinitely in S3 Standard",
        "Move actively changing unpredictable objects directly into Glacier Deep Archive",
        "Store multi-terabyte archival objects on provisioned io2 EBS volumes",
        "Copy data daily to a second Region using S3 Standard without lifecycle expiration",
      ],
      rule: "Use S3 Intelligent-Tiering for unknown or changing access patterns, and Lifecycle transitions to Glacier classes for predictable archival schedules.",
    },
    {
      services: ["VPC Gateway Endpoint", "NAT Gateway", "Amazon S3"],
      constraint: "eliminate NAT Gateway per-GB data processing charges for private subnet S3 transfers",
      requirementTag: "network-cost",
      misconceptionTag: "nat-gw-vs-gateway-endpoint",
      correctSummary:
        "Add a VPC Gateway Endpoint for Amazon S3 and update private subnet route tables so S3 traffic bypasses the NAT Gateway",
      distractors: [
        "Deploy additional NAT Gateways in every subnet to spread the per-GB charge",
        "Route private S3 traffic through an AWS Transit Gateway to another VPC's NAT Gateway",
        "Purchase Dedicated Hosts for the EC2 instances reading from S3",
        "Enable AWS Global Accelerator in front of the private S3 bucket",
      ],
      rule: "VPC Gateway Endpoints for S3 and DynamoDB incur no hourly or data-processing charges and avoid NAT Gateway fees.",
    },
    {
      services: ["EC2 Spot Instances", "Compute Savings Plans", "Auto Scaling"],
      constraint: "lowest compute cost for fault-tolerant, interruptible stateless batch processing",
      requirementTag: "compute-cost",
      misconceptionTag: "spot-vs-reserved-for-batch",
      correctSummary:
        "Run interruptible, checkpointed batch workers on EC2 Spot Instances diversified across multiple instance types in an Auto Scaling group",
      distractors: [
        "Run every short-lived batch worker on On-Demand Dedicated Hosts",
        "Purchase 3-year All Upfront Standard Reserved Instances for spiky 2-hour weekly jobs",
        "Keep maximum-capacity On-Demand instances running 24/7 idle between batch runs",
        "Migrate interruptible stateless batch processing to a single multi-AZ RDS instance",
      ],
      rule: "EC2 Spot Instances offer the steepest compute savings for stateless, fault-tolerant, and interruptible workloads.",
    },
  ],
};

export function buildSyntheticTestFixtures(): SyntheticFixtureSpec[] {
  const fixtures: SyntheticFixtureSpec[] = [];
  let globalIndex = 1;

  for (const domainId of ["D1", "D2", "D3", "D4"] as const) {
    const count = DOMAIN_COUNTS[domainId];
    const tasks = DOMAIN_TASKS.filter((t) => t.domainId === domainId);
    const themes = DOMAIN_SCENARIO_THEMES[domainId];

    for (let i = 0; i < count; i += 1) {
      const task = tasks[i % tasks.length]!;
      const theme = themes[i % themes.length]!;
      const difficulty = DIFFICULTIES[i % DIFFICULTIES.length]!;
      // ~20% multiple-response (5 options, 2 correct), ~80% single-choice (4 options, 1 correct)
      const isMultiple = i % 5 === 4;
      const type: QuestionType = isMultiple ? "multiple" : "single";
      const selectionCount = isMultiple ? 2 : 1;

      const idSuffix = String(globalIndex).padStart(3, "0");
      const externalKey = `synth-fixture-${domainId.toLowerCase()}-${idSuffix}`;

      const stemPrefix = `[SYNTHETIC TEST FIXTURE #${idSuffix} — ENGINE VERIFICATION ONLY]`;
      const stem = isMultiple
        ? `${stemPrefix} A solutions architect is designing a workload aligned with SAA-C03 Task ${task.taskId} (${task.title}). The architecture must satisfy ${theme.constraint} while maintaining observability and operational simplicity across AWS services (${theme.services.join(", ")}). Which TWO actions should the architect take? (Select TWO.)`
        : `${stemPrefix} A company is building an AWS workload mapped to SAA-C03 Task ${task.taskId} (${task.title}). The primary requirement is ${theme.constraint} using ${theme.services[0]}. Which solution meets these requirements?`;

      let options: AnswerOption[];
      let correctOptionIds: string[];

      if (isMultiple) {
        options = [
          {
            id: `${externalKey}-opt-1`,
            text: `${theme.correctSummary} (Primary architectural control).`,
            explanation: `Correct: directly satisfies ${theme.constraint} using managed AWS capabilities with minimal operational overhead.`,
          },
          {
            id: `${externalKey}-opt-2`,
            text: `Validate configuration continuously with automated AWS monitoring and least-privilege guardrails for ${theme.services[0]}.`,
            explanation: `Correct: complements the primary control by enforcing governance and operational observability required by the scenario.`,
          },
          {
            id: `${externalKey}-opt-3`,
            text: `${theme.distractors[0]}.`,
            explanation: `Incorrect: violates the stated requirement (${theme.constraint}) and introduces avoidable operational or security risk.`,
          },
          {
            id: `${externalKey}-opt-4`,
            text: `${theme.distractors[1]}.`,
            explanation: `Incorrect: fails to meet the core constraint (${theme.constraint}) and relies on an anti-pattern for ${task.taskId}.`,
          },
          {
            id: `${externalKey}-opt-5`,
            text: `${theme.distractors[2]}.`,
            explanation: `Incorrect: incompatible with the workload constraints and increases cost or failure blast radius.`,
          },
        ];
        correctOptionIds = [`${externalKey}-opt-1`, `${externalKey}-opt-2`];
      } else {
        options = [
          {
            id: `${externalKey}-opt-1`,
            text: `${theme.correctSummary}.`,
            explanation: `Correct: meets all material constraints (${theme.constraint}) while following AWS Well-Architected best practices.`,
          },
          {
            id: `${externalKey}-opt-2`,
            text: `${theme.distractors[0]}.`,
            explanation: `Incorrect: fails the requirement for ${theme.constraint}.`,
          },
          {
            id: `${externalKey}-opt-3`,
            text: `${theme.distractors[1]}.`,
            explanation: `Incorrect: does not solve ${theme.constraint} and adds unnecessary operational risk or expense.`,
          },
          {
            id: `${externalKey}-opt-4`,
            text: `${theme.distractors[2]}.`,
            explanation: `Incorrect: unsuitable for Task ${task.taskId} and misses the stated constraint.`,
          },
        ];
        correctOptionIds = [`${externalKey}-opt-1`];
      }

      fixtures.push({
        externalKey,
        domainId,
        taskId: task.taskId,
        difficulty,
        type,
        selectionCount,
        stem,
        options,
        correctOptionIds,
        winningRationale: `This synthetic test fixture validates ${task.taskId} (${task.title}): ${theme.correctSummary}. It satisfies ${theme.constraint} while avoiding the failure modes of every distractor.`,
        decidingRule: theme.rule,
        awsServices: theme.services,
        requirementTags: [theme.requirementTag, "synthetic-fixture"],
        misconceptionTags: [theme.misconceptionTag],
        evidenceUrl: DOMAINS[domainId].sourceUrl,
        evidenceTitle: `AWS SAA-C03 Exam Guide — ${DOMAINS[domainId].title} (Rev ${EXAM_GUIDE_METADATA.guideRevision})`,
        evidenceFact: `Synthetic engine test fixture referencing official Task ${task.taskId}: ${task.title}.`,
      });

      globalIndex += 1;
    }
  }

  return fixtures;
}

export async function seedSyntheticTestFixtures(db: PrismaClient): Promise<{
  created: number;
  existing: number;
  totalFixtures: number;
}> {
  const fixtures = buildSyntheticTestFixtures();
  let created = 0;
  let existing = 0;

  for (const spec of fixtures) {
    const found = await db.question.findUnique({
      where: { externalKey: spec.externalKey },
    });

    if (found) {
      existing += 1;
      continue;
    }

    const contentHash = crypto
      .createHash("sha256")
      .update(`${spec.externalKey}:${spec.stem}:${JSON.stringify(spec.options)}`)
      .digest("hex");

    const now = new Date();

    await db.$transaction(async (tx) => {
      const q = await tx.question.create({
        data: {
          externalKey: spec.externalKey,
          isTestFixture: true,
        },
      });

      const qv = await tx.questionVersion.create({
        data: {
          questionId: q.id,
          version: 1,
          examCode: EXAM_GUIDE_METADATA.examCode,
          guideRevision: EXAM_GUIDE_METADATA.guideRevision,
          domainId: spec.domainId,
          taskId: spec.taskId,
          topicsJson: JSON.stringify([spec.taskId]),
          awsServicesJson: JSON.stringify(spec.awsServices),
          requirementTagsJson: JSON.stringify(spec.requirementTags),
          misconceptionTagsJson: JSON.stringify(spec.misconceptionTags),
          difficulty: spec.difficulty,
          type: spec.type,
          stem: spec.stem,
          selectionCount: spec.selectionCount,
          optionsJson: JSON.stringify(spec.options),
          correctOptionIdsJson: JSON.stringify(spec.correctOptionIds),
          winningRationale: spec.winningRationale,
          decidingRule: spec.decidingRule,
          authoredByJson: JSON.stringify({
            kind: "human",
            note: "Synthetic test fixture for M1 exam engine testing ONLY",
          }),
          status: "APPROVED",
          isTestFixture: true,
          allowOptionShuffle: true,
          contentHash,
          reviewedAt: now,
          approvedAt: now,
          lastVerifiedAt: now,
        },
      });

      await tx.questionEvidence.create({
        data: {
          questionVersionId: qv.id,
          sourceTitle: spec.evidenceTitle,
          url: spec.evidenceUrl,
          relevantFact: spec.evidenceFact,
          verificationStatus: "unverified",
        },
      });

      await tx.question.update({
        where: { id: q.id },
        data: { latestVersionId: qv.id },
      });
    });

    created += 1;
  }

  return { created, existing, totalFixtures: fixtures.length };
}

export async function clearSyntheticTestFixtures(db: PrismaClient): Promise<number> {
  // Remove exam sessions that used test fixtures first (due to Restrict FK on QuestionVersion)
  await db.examSession.deleteMany({
    where: { useTestFixtures: true },
  });

  const deleted = await db.question.deleteMany({
    where: { isTestFixture: true },
  });
  return deleted.count;
}
