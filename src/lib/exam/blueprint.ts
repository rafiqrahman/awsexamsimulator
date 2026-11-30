export const DOMAIN_IDS = ["D1", "D2", "D3", "D4"] as const;
export type DomainId = (typeof DOMAIN_IDS)[number];

export type ExamMode = "strict_full" | "practice_30" | "practice_15";

export interface DomainBlueprint {
  id: DomainId;
  title: string;
  shortTitle: string;
  weightPercent: number;
  sourceUrl: string;
  fullExamTotal: number;
  fullExamScored: number;
  fullExamPilot: number;
}

export interface TaskBlueprint {
  taskId: string;
  domainId: DomainId;
  title: string;
  description: string;
  sourceUrl: string;
}

export const EXAM_GUIDE_METADATA = {
  examCode: "SAA-C03" as const,
  guideRevision: "1.1",
  publishedDate: "2026-10-29",
  guideUrl:
    "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03.html",
  inScopeUrl:
    "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/saa-03-in-scope-services.html",
  outOfScopeUrl:
    "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/saa-03-out-of-scope-services.html",
  revisionsUrl:
    "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/saa-03-revisions.html",
  officialTotalQuestions: 65,
  officialScoredQuestions: 50,
  officialUnscoredQuestions: 15,
  officialDurationMinutes: 130,
  officialPassingScaledScore: 720,
  officialScaledScoreMin: 100,
  officialScaledScoreMax: 1000,
} as const;

export const DOMAINS: Record<DomainId, DomainBlueprint> = {
  D1: {
    id: "D1",
    title: "Design Secure Architectures",
    shortTitle: "Security",
    weightPercent: 30,
    sourceUrl:
      "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03-domain1.html",
    fullExamTotal: 19,
    fullExamScored: 15,
    fullExamPilot: 4,
  },
  D2: {
    id: "D2",
    title: "Design Resilient Architectures",
    shortTitle: "Resilience",
    weightPercent: 26,
    sourceUrl:
      "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03-domain2.html",
    fullExamTotal: 17,
    fullExamScored: 13,
    fullExamPilot: 4,
  },
  D3: {
    id: "D3",
    title: "Design High-Performing Architectures",
    shortTitle: "Performance",
    weightPercent: 24,
    sourceUrl:
      "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03-domain3.html",
    fullExamTotal: 16,
    fullExamScored: 12,
    fullExamPilot: 4,
  },
  D4: {
    id: "D4",
    title: "Design Cost-Optimized Architectures",
    shortTitle: "Cost Optimization",
    weightPercent: 20,
    sourceUrl:
      "https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03-domain4.html",
    fullExamTotal: 13,
    fullExamScored: 10,
    fullExamPilot: 3,
  },
};

export const DOMAIN_TASKS: readonly TaskBlueprint[] = [
  // D1: Security (30%)
  {
    taskId: "1.1",
    domainId: "D1",
    title: "Design secure access to AWS resources",
    description:
      "IAM, identity federation, roles, STS, AWS Organizations SCPs, least privilege, policy evaluation, and cross-account access.",
    sourceUrl: DOMAINS.D1.sourceUrl,
  },
  {
    taskId: "1.2",
    domainId: "D1",
    title: "Design secure workloads and applications",
    description:
      "VPC and network security, security groups vs NACLs, VPC endpoints, WAF/Shield application defense, encryption in transit, and access controls.",
    sourceUrl: DOMAINS.D1.sourceUrl,
  },
  {
    taskId: "1.3",
    domainId: "D1",
    title: "Determine appropriate data security controls",
    description:
      "KMS key management and policies, Secrets Manager, encryption at rest, data classification, access controls, backups, and protection.",
    sourceUrl: DOMAINS.D1.sourceUrl,
  },
  // D2: Resilience (26%)
  {
    taskId: "2.1",
    domainId: "D2",
    title: "Design scalable and loosely coupled architectures",
    description:
      "Queues (SQS), pub/sub (SNS), EventBridge, API Gateway, stateless workloads, caching, serverless, containers, and multi-tier decoupling.",
    sourceUrl: DOMAINS.D2.sourceUrl,
  },
  {
    taskId: "2.2",
    domainId: "D2",
    title: "Design highly available and/or fault-tolerant architectures",
    description:
      "Multi-AZ vs Multi-Region, failover, RTO/RPO targets, disaster recovery patterns, AWS Backup, and cross-Region replication.",
    sourceUrl: DOMAINS.D2.sourceUrl,
  },
  // D3: Performance (24%)
  {
    taskId: "3.1",
    domainId: "D3",
    title: "Determine high-performing and/or scalable storage solutions",
    description:
      "S3, EBS, EFS, FSx, storage access patterns, throughput, IOPS, and latency requirements.",
    sourceUrl: DOMAINS.D3.sourceUrl,
  },
  {
    taskId: "3.2",
    domainId: "D3",
    title: "Design high-performing and elastic compute solutions",
    description:
      "EC2 instance families, Auto Scaling, Lambda, ECS/EKS containers, placement groups, and compute performance metrics.",
    sourceUrl: DOMAINS.D3.sourceUrl,
  },
  {
    taskId: "3.3",
    domainId: "D3",
    title: "Determine high-performing database solutions",
    description:
      "Aurora, RDS, DynamoDB, ElastiCache/DAX, read replicas, partitioning, and workload access patterns.",
    sourceUrl: DOMAINS.D3.sourceUrl,
  },
  {
    taskId: "3.4",
    domainId: "D3",
    title: "Determine high-performing and/or scalable network architectures",
    description:
      "Route 53 routing policies, CloudFront, Global Accelerator, VPC peering/Transit Gateway, Direct Connect, and DNS/edge connectivity.",
    sourceUrl: DOMAINS.D3.sourceUrl,
  },
  {
    taskId: "3.5",
    domainId: "D3",
    title: "Determine high-performing data ingestion and transformation solutions",
    description:
      "Streaming (Kinesis/MSK), batch pipelines, Glue, Athena, EMR, DataSync, and analytics ingestion architectures.",
    sourceUrl: DOMAINS.D3.sourceUrl,
  },
  // D4: Cost Optimization (20%)
  {
    taskId: "4.1",
    domainId: "D4",
    title: "Design cost-optimized storage solutions",
    description:
      "S3 storage classes and Intelligent-Tiering, lifecycle policies, archival (Glacier), backup retention, and storage transfer costs.",
    sourceUrl: DOMAINS.D4.sourceUrl,
  },
  {
    taskId: "4.2",
    domainId: "D4",
    title: "Design cost-optimized compute solutions",
    description:
      "Savings Plans, Reserved Instances, Spot Instances, right-sizing, Auto Scaling, and serverless vs container cost trade-offs.",
    sourceUrl: DOMAINS.D4.sourceUrl,
  },
  {
    taskId: "4.3",
    domainId: "D4",
    title: "Design cost-optimized database solutions",
    description:
      "On-demand vs provisioned capacity, Aurora Serverless, managed database sizing, storage scaling, and licensing economics.",
    sourceUrl: DOMAINS.D4.sourceUrl,
  },
  {
    taskId: "4.4",
    domainId: "D4",
    title: "Design cost-optimized network architectures",
    description:
      "Inter-AZ and inter-Region data transfer optimization, NAT Gateway vs Gateway/Interface VPC endpoints, CloudFront egress, and connectivity trade-offs.",
    sourceUrl: DOMAINS.D4.sourceUrl,
  },
] as const;

export const TASK_BY_ID: Record<string, TaskBlueprint> = Object.fromEntries(
  DOMAIN_TASKS.map((t) => [t.taskId, t])
);

export function isValidTaskForDomain(domainId: DomainId, taskId: string): boolean {
  const task = TASK_BY_ID[taskId];
  return Boolean(task && task.domainId === domainId);
}

export interface DomainQuota {
  total: number;
  scored: number;
  pilot: number;
}

export type DomainQuotaMap = Record<DomainId, DomainQuota>;

/**
 * Deterministic full 65-question simulator allocation (Spec §1.2):
 * D1: 15 scored + 4 pilot = 19
 * D2: 13 scored + 4 pilot = 17
 * D3: 12 scored + 4 pilot = 16
 * D4: 10 scored + 3 pilot = 13
 * Total: 50 scored + 15 pilot = 65
 */
export const FULL_EXAM_QUOTAS: DomainQuotaMap = {
  D1: { total: 19, scored: 15, pilot: 4 },
  D2: { total: 17, scored: 13, pilot: 4 },
  D3: { total: 16, scored: 12, pilot: 4 },
  D4: { total: 13, scored: 10, pilot: 3 },
};

/**
 * Largest-remainder (Hamilton) apportionment for shorter practice presets (e.g., 15 or 30 questions).
 * Does not invent hidden pilot items for short presets (Spec §1.2).
 */
export function computeHamiltonQuotas(totalQuestions: number): DomainQuotaMap {
  if (!Number.isInteger(totalQuestions) || totalQuestions <= 0) {
    throw new Error("totalQuestions must be a positive integer");
  }

  const exact = DOMAIN_IDS.map((id) => {
    const raw = (totalQuestions * DOMAINS[id].weightPercent) / 100;
    const floor = Math.floor(raw);
    return { id, floor, remainder: raw - floor };
  });

  const allocated = exact.reduce((sum, item) => sum + item.floor, 0);
  let remaining = totalQuestions - allocated;

  // Deterministic tie-break: higher remainder first, then higher domain weight, then domain ID order.
  const sortedByRemainder = [...exact].sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-12) {
      return b.remainder - a.remainder;
    }
    if (DOMAINS[b.id].weightPercent !== DOMAINS[a.id].weightPercent) {
      return DOMAINS[b.id].weightPercent - DOMAINS[a.id].weightPercent;
    }
    return a.id.localeCompare(b.id);
  });

  const counts: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };
  for (const entry of exact) {
    counts[entry.id] = entry.floor;
  }
  for (const entry of sortedByRemainder) {
    if (remaining <= 0) break;
    counts[entry.id] += 1;
    remaining -= 1;
  }

  return {
    D1: { total: counts.D1, scored: counts.D1, pilot: 0 },
    D2: { total: counts.D2, scored: counts.D2, pilot: 0 },
    D3: { total: counts.D3, scored: counts.D3, pilot: 0 },
    D4: { total: counts.D4, scored: counts.D4, pilot: 0 },
  };
}

export interface ExamPresetConfig {
  mode: ExamMode;
  label: string;
  description: string;
  totalQuestions: number;
  scoredCount: number;
  pilotCount: number;
  durationMinutes: number;
  isFullSimulation: boolean;
  quotas: DomainQuotaMap;
}

export const EXAM_PRESETS: Record<ExamMode, ExamPresetConfig> = {
  strict_full: {
    mode: "strict_full",
    label: "Full Strict Mock Exam",
    description:
      "65 questions, 130 minutes, 50 internally scored + 15 hidden pilot items balanced across SAA-C03 domains. Answers and explanations stay locked until submission.",
    totalQuestions: 65,
    scoredCount: 50,
    pilotCount: 15,
    durationMinutes: 130,
    isFullSimulation: true,
    quotas: FULL_EXAM_QUOTAS,
  },
  practice_30: {
    mode: "practice_30",
    label: "Timed Practice Set (30 Questions)",
    description:
      "30 questions, 60 minutes, proportionally balanced by domain using largest-remainder allocation. Custom practice — not a full exam simulation.",
    totalQuestions: 30,
    scoredCount: 30,
    pilotCount: 0,
    durationMinutes: 60,
    isFullSimulation: false,
    quotas: computeHamiltonQuotas(30),
  },
  practice_15: {
    mode: "practice_15",
    label: "Diagnostic Sprint (15 Questions)",
    description:
      "15 questions, 30 minutes, proportionally balanced across domains. Custom practice — not a full exam simulation.",
    totalQuestions: 15,
    scoredCount: 15,
    pilotCount: 0,
    durationMinutes: 30,
    isFullSimulation: false,
    quotas: computeHamiltonQuotas(15),
  },
};
