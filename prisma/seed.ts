import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  DOMAIN_TASKS,
  DOMAINS,
  EXAM_GUIDE_METADATA,
  FULL_EXAM_QUOTAS,
  type DomainId,
} from "../src/lib/exam/blueprint";

const prisma = new PrismaClient();

const DEMO_DRAFTS: Array<{
  externalKey: string;
  domainId: DomainId;
  taskId: string;
  difficulty: "easy" | "medium" | "hard";
  type: "single" | "multiple";
  selectionCount: number;
  stem: string;
  options: Array<{ id: string; text: string; explanation: string }>;
  correctOptionIds: string[];
  winningRationale: string;
  decidingRule: string;
  awsServices: string[];
}> = [
  {
    externalKey: "demo-draft-001",
    domainId: "D1",
    taskId: "1.1",
    difficulty: "easy",
    type: "single",
    selectionCount: 1,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] An application running on Amazon EC2 needs read-only access to a specific Amazon S3 bucket. Security policy forbids storing static access keys on instances. Which approach meets this requirement?",
    options: [
      {
        id: "d1-opt-a",
        text: "Attach an IAM role with a least-privilege S3 read policy to the EC2 instance profile.",
        explanation:
          "Correct: EC2 retrieves short-lived STS credentials automatically via IMDSv2 without static keys.",
      },
      {
        id: "d1-opt-b",
        text: "Create an IAM user and export its access keys inside /etc/environment on the instance.",
        explanation: "Incorrect: stores long-lived static credentials directly on the instance.",
      },
      {
        id: "d1-opt-c",
        text: "Make the S3 bucket public and restrict access by Security Group.",
        explanation:
          "Incorrect: Security Groups do not filter S3 bucket access, and making the bucket public violates least privilege.",
      },
      {
        id: "d1-opt-d",
        text: "Use AWS root account credentials rotated every 90 days.",
        explanation: "Incorrect: root credentials must never be used for routine application access.",
      },
    ],
    correctOptionIds: ["d1-opt-a"],
    winningRationale:
      "IAM roles attached via EC2 instance profiles eliminate static credential storage and scope permissions to the target bucket.",
    decidingRule:
      "Always prefer IAM roles with temporary STS credentials over static IAM user keys for AWS compute resources.",
    awsServices: ["IAM", "STS", "EC2", "S3"],
  },
  {
    externalKey: "demo-draft-002",
    domainId: "D2",
    taskId: "2.2",
    difficulty: "medium",
    type: "single",
    selectionCount: 1,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] A stateful relational workload on Amazon RDS for PostgreSQL requires automatic failover within 1–2 minutes if an Availability Zone fails, with zero data loss and minimal operational effort. What should the architect configure?",
    options: [
      {
        id: "d2-opt-a",
        text: "Enable Amazon RDS Multi-AZ deployment.",
        explanation:
          "Correct: provides synchronous standby replication in another AZ with automated DNS failover.",
      },
      {
        id: "d2-opt-b",
        text: "Create a same-Region RDS Read Replica.",
        explanation:
          "Incorrect: read replicas use asynchronous replication and require manual promotion rather than automated HA failover.",
      },
      {
        id: "d2-opt-c",
        text: "Schedule hourly automated snapshots to Amazon S3.",
        explanation:
          "Incorrect: restoring from hourly snapshots risks up to an hour of data loss and fails the 1–2 minute RTO.",
      },
      {
        id: "d2-opt-d",
        text: "Add an Amazon ElastiCache cluster in front of the single-AZ database.",
        explanation:
          "Incorrect: caching improves read performance but does not protect database durability or availability during an AZ failure.",
      },
    ],
    correctOptionIds: ["d2-opt-a"],
    winningRationale:
      "RDS Multi-AZ synchronously replicates writes to a standby in a second AZ and automatically fails over on AZ outage.",
    decidingRule:
      "Choose RDS Multi-AZ for high availability and automatic failover; choose Read Replicas for scaling read throughput.",
    awsServices: ["Amazon RDS"],
  },
  {
    externalKey: "demo-draft-003",
    domainId: "D3",
    taskId: "3.1",
    difficulty: "medium",
    type: "single",
    selectionCount: 1,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] Multiple Linux EC2 instances spread across three Availability Zones must concurrently read and write shared POSIX files with minimal management overhead. Which storage service should be used?",
    options: [
      {
        id: "d3-opt-a",
        text: "Amazon EFS with mount targets in each Availability Zone.",
        explanation:
          "Correct: EFS is a managed, elastic, multi-AZ POSIX file system supporting concurrent NFSv4 access.",
      },
      {
        id: "d3-opt-b",
        text: "Amazon EBS gp3 volume with Multi-Attach enabled.",
        explanation:
          "Incorrect: EBS volumes are scoped to a single Availability Zone and gp3 does not support Multi-Attach.",
      },
      {
        id: "d3-opt-c",
        text: "EC2 Instance Store NVMe volumes.",
        explanation:
          "Incorrect: instance store volumes are ephemeral and local to a single physical host.",
      },
      {
        id: "d3-opt-d",
        text: "Amazon S3 Glacier Instant Retrieval.",
        explanation:
          "Incorrect: S3 is object storage rather than a shared POSIX file system.",
      },
    ],
    correctOptionIds: ["d3-opt-a"],
    winningRationale:
      "Amazon EFS natively provides managed multi-AZ concurrent POSIX storage for Linux EC2 instances.",
    decidingRule:
      "When Linux EC2 instances across multiple AZs need shared POSIX file storage, choose Amazon EFS.",
    awsServices: ["Amazon EFS", "Amazon EC2"],
  },
  {
    externalKey: "demo-draft-004",
    domainId: "D4",
    taskId: "4.4",
    difficulty: "easy",
    type: "single",
    selectionCount: 1,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] EC2 instances in private subnets download terabytes of data daily from Amazon S3 through a NAT Gateway, resulting in high monthly data processing charges. How can the architect reduce this network cost with minimal effort?",
    options: [
      {
        id: "d4-opt-a",
        text: "Create a VPC Gateway Endpoint for Amazon S3 and associate it with the private subnet route tables.",
        explanation:
          "Correct: S3 Gateway Endpoints have no hourly or per-GB processing fee and keep traffic on the AWS private network.",
      },
      {
        id: "d4-opt-b",
        text: "Deploy a second NAT Gateway in the same Availability Zone.",
        explanation:
          "Incorrect: adds hourly charges without eliminating per-GB NAT Gateway data processing fees.",
      },
      {
        id: "d4-opt-c",
        text: "Enable S3 Transfer Acceleration on the bucket.",
        explanation:
          "Incorrect: Transfer Acceleration is for long-distance internet uploads and adds per-GB fees.",
      },
      {
        id: "d4-opt-d",
        text: "Route private subnet traffic through an AWS Transit Gateway.",
        explanation:
          "Incorrect: Transit Gateway incurs attachment and per-GB processing charges.",
      },
    ],
    correctOptionIds: ["d4-opt-a"],
    winningRationale:
      "Gateway VPC Endpoints for S3 eliminate NAT Gateway data processing charges while keeping traffic private.",
    decidingRule:
      "Always use Gateway VPC Endpoints (not NAT Gateways) for private VPC access to S3 and DynamoDB.",
    awsServices: ["Amazon VPC", "Amazon S3", "NAT Gateway"],
  },
  {
    externalKey: "demo-draft-005",
    domainId: "D1",
    taskId: "1.2",
    difficulty: "medium",
    type: "multiple",
    selectionCount: 2,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] A public web application behind an Application Load Balancer experiences Layer 7 SQL injection probes and sudden HTTP flood spikes. Which TWO managed AWS services should the architect combine to protect the application? (Select TWO.)",
    options: [
      {
        id: "d5-opt-a",
        text: "Attach an AWS WAF web ACL with managed SQLi and rate-based rules to the ALB.",
        explanation: "Correct: AWS WAF inspects HTTP/HTTPS requests for SQLi and enforces rate limits.",
      },
      {
        id: "d5-opt-b",
        text: "Place Amazon CloudFront in front of the ALB to absorb edge traffic and leverage AWS Shield.",
        explanation:
          "Correct: CloudFront distributes traffic globally with AWS Shield DDoS protection at edge locations.",
      },
      {
        id: "d5-opt-c",
        text: "Replace the ALB with VPC Flow Logs.",
        explanation: "Incorrect: VPC Flow Logs capture IP metadata for monitoring; they do not block attacks.",
      },
      {
        id: "d5-opt-d",
        text: "Use Amazon Macie to block incoming SQL injection packets.",
        explanation: "Incorrect: Macie discovers sensitive data in S3, not inline HTTP attack filtering.",
      },
      {
        id: "d5-opt-e",
        text: "Configure an IAM password policy for anonymous internet users.",
        explanation: "Incorrect: IAM password policies apply to IAM users, not public web traffic.",
      },
    ],
    correctOptionIds: ["d5-opt-a", "d5-opt-b"],
    winningRationale:
      "AWS WAF handles Layer 7 SQL injection and HTTP rate limiting, while CloudFront + Shield protect against volumetric edge floods.",
    decidingRule:
      "Use AWS WAF for Layer 7 filtering (SQLi/XSS/rate limits) and CloudFront + Shield for edge DDoS resilience.",
    awsServices: ["AWS WAF", "Amazon CloudFront", "AWS Shield", "ALB"],
  },
  {
    externalKey: "demo-draft-006",
    domainId: "D2",
    taskId: "2.1",
    difficulty: "medium",
    type: "single",
    selectionCount: 1,
    stem: "[DEMO EXAMPLE DRAFT — NOT APPROVED FOR EXAM] An order-processing microservice receives unpredictable order bursts during flash sales and must decouple order intake from downstream fulfillment workers so no orders are dropped if workers scale slowly. Which service fits best?",
    options: [
      {
        id: "d6-opt-a",
        text: "Amazon SQS queue between order intake and fulfillment workers.",
        explanation:
          "Correct: SQS durably buffers messages until workers pull and process them at their own pace.",
      },
      {
        id: "d6-opt-b",
        text: "Amazon Route 53 weighted routing directly to worker instances.",
        explanation: "Incorrect: DNS routing does not buffer burst traffic or prevent dropped requests.",
      },
      {
        id: "d6-opt-c",
        text: "AWS Direct Connect between microservices.",
        explanation: "Incorrect: Direct Connect is for dedicated on-premises-to-AWS network connectivity.",
      },
      {
        id: "d6-opt-d",
        text: "Amazon CloudWatch Logs subscription to invoke synchronous retries forever.",
        explanation: "Incorrect: log subscriptions are not a durable transactional order buffer.",
      },
    ],
    correctOptionIds: ["d6-opt-a"],
    winningRationale:
      "Amazon SQS provides durable asynchronous decoupling between producers and consumers during traffic bursts.",
    decidingRule:
      "Use Amazon SQS to buffer asynchronous work and decouple producer bursts from consumer capacity.",
    awsServices: ["Amazon SQS"],
  },
];

async function main() {
  // 1. Default AppConfig
  await prisma.appConfig.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      examCode: EXAM_GUIDE_METADATA.examCode,
      guideRevision: EXAM_GUIDE_METADATA.guideRevision,
      schemaVersion: "1.0.0",
      firstRunCompleted: false,
      preferencesJson: JSON.stringify({
        timerWarningsMinutes: [30, 10, 5],
        timerWarningsEnabled: true,
        theme: "system",
      }),
    },
    update: {},
  });

  // 2. Official SAA-C03 Revision 1.1 Blueprint & 14 Domain Tasks
  const blueprint = await prisma.awsExamBlueprint.upsert({
    where: {
      examCode_guideRevision: {
        examCode: EXAM_GUIDE_METADATA.examCode,
        guideRevision: EXAM_GUIDE_METADATA.guideRevision,
      },
    },
    create: {
      examCode: EXAM_GUIDE_METADATA.examCode,
      guideRevision: EXAM_GUIDE_METADATA.guideRevision,
      publishedAt: EXAM_GUIDE_METADATA.publishedDate,
      guideUrl: EXAM_GUIDE_METADATA.guideUrl,
      weightsJson: JSON.stringify({
        weights: {
          D1: DOMAINS.D1.weightPercent,
          D2: DOMAINS.D2.weightPercent,
          D3: DOMAINS.D3.weightPercent,
          D4: DOMAINS.D4.weightPercent,
        },
        fullExamQuotas: FULL_EXAM_QUOTAS,
      }),
      active: true,
    },
    update: {
      active: true,
    },
  });

  for (const task of DOMAIN_TASKS) {
    const domain = DOMAINS[task.domainId];
    await prisma.examDomainTask.upsert({
      where: {
        blueprintId_taskId: {
          blueprintId: blueprint.id,
          taskId: task.taskId,
        },
      },
      create: {
        blueprintId: blueprint.id,
        domainId: task.domainId,
        domainTitle: domain.title,
        domainWeight: domain.weightPercent,
        taskId: task.taskId,
        taskTitle: task.title,
        description: task.description,
        sourceUrl: task.sourceUrl,
      },
      update: {
        domainTitle: domain.title,
        domainWeight: domain.weightPercent,
        taskTitle: task.title,
        description: task.description,
        sourceUrl: task.sourceUrl,
      },
    });
  }

  // 3. Seed 6 clearly labeled demo DRAFT examples (NOT approved for production exam)
  let draftsCreated = 0;
  for (const item of DEMO_DRAFTS) {
    const existing = await prisma.question.findUnique({
      where: { externalKey: item.externalKey },
    });
    if (existing) continue;

    const contentHash = crypto
      .createHash("sha256")
      .update(`${item.externalKey}:${item.stem}`)
      .digest("hex");

    await prisma.$transaction(async (tx) => {
      const q = await tx.question.create({
        data: {
          externalKey: item.externalKey,
          isTestFixture: false,
        },
      });

      const qv = await tx.questionVersion.create({
        data: {
          questionId: q.id,
          version: 1,
          examCode: EXAM_GUIDE_METADATA.examCode,
          guideRevision: EXAM_GUIDE_METADATA.guideRevision,
          domainId: item.domainId,
          taskId: item.taskId,
          awsServicesJson: JSON.stringify(item.awsServices),
          difficulty: item.difficulty,
          type: item.type,
          stem: item.stem,
          selectionCount: item.selectionCount,
          optionsJson: JSON.stringify(item.options),
          correctOptionIdsJson: JSON.stringify(item.correctOptionIds),
          winningRationale: item.winningRationale,
          decidingRule: item.decidingRule,
          authoredByJson: JSON.stringify({ kind: "human", note: "Demo draft example" }),
          status: "DRAFT",
          isTestFixture: false,
          contentHash,
        },
      });

      await tx.questionEvidence.create({
        data: {
          questionVersionId: qv.id,
          sourceTitle: `AWS SAA-C03 Guide — ${DOMAINS[item.domainId].title}`,
          url: DOMAINS[item.domainId].sourceUrl,
          relevantFact: `Demo draft mapped to Task ${item.taskId}. Requires human verification before approval.`,
          verificationStatus: "unverified",
        },
      });

      await tx.question.update({
        where: { id: q.id },
        data: { latestVersionId: qv.id },
      });
    });

    draftsCreated += 1;
  }

  console.log(
    `Seed complete: SAA-C03 Rev ${EXAM_GUIDE_METADATA.guideRevision} (${DOMAIN_TASKS.length} tasks), ${draftsCreated} demo DRAFT items added. Approved production questions: 0.`
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
