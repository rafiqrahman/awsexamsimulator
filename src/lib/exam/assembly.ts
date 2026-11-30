import {
  DOMAIN_IDS,
  EXAM_PRESETS,
  isValidTaskForDomain,
  type DomainId,
  type DomainQuotaMap,
  type ExamMode,
} from "@/lib/exam/blueprint";
import { createSeededRng, seededShuffle } from "@/lib/exam/rng";
import type { AnswerOption, Difficulty, QuestionStatus, QuestionType } from "@/lib/schemas/question";

export interface CandidateQuestionVersion {
  id: string;
  questionId: string;
  version: number;
  domainId: DomainId;
  taskId: string;
  difficulty: Difficulty;
  type: QuestionType;
  selectionCount: number;
  options: AnswerOption[];
  correctOptionIds: string[];
  status: QuestionStatus;
  isTestFixture: boolean;
  allowOptionShuffle: boolean;
  exposureCount: number;
}

export interface AssembledExamItem {
  position: number;
  questionVersionId: string;
  questionId: string;
  domainId: DomainId;
  taskId: string;
  shuffledOptionIds: string[];
  isPilot: boolean;
}

export interface AssemblyResult {
  mode: ExamMode;
  seed: string;
  quotas: DomainQuotaMap;
  items: AssembledExamItem[];
  totalQuestions: number;
  scoredCount: number;
  pilotCount: number;
}

export class InsufficientBankError extends Error {
  public readonly code = "INSUFFICIENT_APPROVED_ITEMS";
  public readonly shortfalls: Record<DomainId, number>;
  public readonly available: Record<DomainId, number>;
  public readonly required: Record<DomainId, number>;

  constructor(
    shortfalls: Record<DomainId, number>,
    available: Record<DomainId, number>,
    required: Record<DomainId, number>,
    mode: ExamMode,
    useTestFixtures: boolean
  ) {
    const label = useTestFixtures ? "synthetic test fixtures" : "approved production questions";
    const missingSummary = DOMAIN_IDS.filter((d) => shortfalls[d] > 0)
      .map((d) => `${d}: short by ${shortfalls[d]} (${available[d]}/${required[d]})`)
      .join(", ");
    super(
      `Cannot assemble ${mode} exam: insufficient eligible ${label}. ${missingSummary}.`
    );
    this.name = "InsufficientBankError";
    this.shortfalls = shortfalls;
    this.available = available;
    this.required = required;
  }
}

export function isCandidateEligible(
  candidate: CandidateQuestionVersion,
  opts: { useTestFixtures: boolean }
): boolean {
  if (candidate.status !== "APPROVED") return false;
  if (candidate.isTestFixture !== opts.useTestFixtures) return false;
  if (!isValidTaskForDomain(candidate.domainId, candidate.taskId)) return false;

  const optionIds = new Set(candidate.options.map((o) => o.id));
  if (optionIds.size !== candidate.options.length) return false;

  if (candidate.type === "single") {
    if (candidate.options.length !== 4) return false;
    if (candidate.correctOptionIds.length !== 1 || candidate.selectionCount !== 1) return false;
  } else {
    if (candidate.options.length < 5) return false;
    if (candidate.correctOptionIds.length < 2) return false;
    if (candidate.selectionCount !== candidate.correctOptionIds.length) return false;
  }

  for (const cid of candidate.correctOptionIds) {
    if (!optionIds.has(cid)) return false;
  }

  return true;
}

/**
 * Target practice difficulty proportions (20% easy / 55% medium / 25% hard; Spec §10.2).
 * Used as a soft preference during selection — never rejects a valid pool if exact mix isn't present.
 */
function pickFromDomainPool(
  pool: CandidateQuestionVersion[],
  targetCount: number,
  rng: () => number
): CandidateQuestionVersion[] {
  // Shuffle first for deterministic tie-breaking, then prefer lower exposureCount.
  const shuffled = seededShuffle(pool, rng);
  shuffled.sort((a, b) => a.exposureCount - b.exposureCount);

  // Deduplicate by logical questionId (keep lowest exposure / first shuffled version).
  const byQuestionId = new Map<string, CandidateQuestionVersion>();
  for (const item of shuffled) {
    if (!byQuestionId.has(item.questionId)) {
      byQuestionId.set(item.questionId, item);
    }
  }
  const uniquePool = Array.from(byQuestionId.values());

  // Round-robin across tasks within the domain to maximize task coverage while respecting exposure.
  const taskBuckets = new Map<string, CandidateQuestionVersion[]>();
  for (const item of uniquePool) {
    const bucket = taskBuckets.get(item.taskId) ?? [];
    bucket.push(item);
    taskBuckets.set(item.taskId, bucket);
  }

  const taskKeys = seededShuffle(Array.from(taskBuckets.keys()).sort(), rng);
  const selected: CandidateQuestionVersion[] = [];
  const selectedIds = new Set<string>();

  // Target difficulty buckets as gentle tie-breaker on first pass
  const targetEasy = Math.round(targetCount * 0.2);
  const targetHard = Math.round(targetCount * 0.25);
  const targetMedium = Math.max(0, targetCount - targetEasy - targetHard);
  const diffRemaining: Record<Difficulty, number> = {
    easy: targetEasy,
    medium: targetMedium,
    hard: targetHard,
  };

  const pickRoundRobin = (restrictToUnseen: boolean) => {
    let progress = true;
    while (selected.length < targetCount && progress) {
      progress = false;
      for (const taskKey of taskKeys) {
        if (selected.length >= targetCount) break;
        const bucket = taskBuckets.get(taskKey);
        if (!bucket || bucket.length === 0) continue;

        const minExposure = bucket[0]!.exposureCount;
        if (restrictToUnseen && minExposure > 0) continue;

        // Prefer an item whose difficulty still has remaining budget, among minimum exposure in bucket.
        let chosenIdx = bucket.findIndex(
          (c) => c.exposureCount === minExposure && diffRemaining[c.difficulty] > 0
        );
        if (chosenIdx === -1) {
          chosenIdx = 0;
        }

        const [chosen] = bucket.splice(chosenIdx, 1);
        if (chosen && !selectedIds.has(chosen.questionId)) {
          selected.push(chosen);
          selectedIds.add(chosen.questionId);
          if (diffRemaining[chosen.difficulty] > 0) {
            diffRemaining[chosen.difficulty] -= 1;
          }
          progress = true;
        }
      }
    }
  };

  // Pass 1: exhaust completely unseen items (never seen in exams OR study mode) first.
  pickRoundRobin(true);
  // Pass 2: if unseen items are insufficient, fill remaining slots by lowest exposure.
  pickRoundRobin(false);

  return selected;
}

export function assembleExam(args: {
  mode: ExamMode;
  candidates: CandidateQuestionVersion[];
  seed: string;
  useTestFixtures?: boolean;
}): AssemblyResult {
  const preset = EXAM_PRESETS[args.mode];
  const useTestFixtures = args.useTestFixtures ?? false;
  const rng = createSeededRng(args.seed);

  const eligible = args.candidates.filter((c) =>
    isCandidateEligible(c, { useTestFixtures })
  );

  // Deduplicate logical questions per domain to count true available items.
  const poolsByDomain: Record<DomainId, CandidateQuestionVersion[]> = {
    D1: [],
    D2: [],
    D3: [],
    D4: [],
  };
  const seenQuestionIdsByDomain: Record<DomainId, Set<string>> = {
    D1: new Set(),
    D2: new Set(),
    D3: new Set(),
    D4: new Set(),
  };

  for (const item of eligible) {
    if (!seenQuestionIdsByDomain[item.domainId].has(item.questionId)) {
      seenQuestionIdsByDomain[item.domainId].add(item.questionId);
      poolsByDomain[item.domainId].push(item);
    }
  }

  const available: Record<DomainId, number> = {
    D1: poolsByDomain.D1.length,
    D2: poolsByDomain.D2.length,
    D3: poolsByDomain.D3.length,
    D4: poolsByDomain.D4.length,
  };
  const required: Record<DomainId, number> = {
    D1: preset.quotas.D1.total,
    D2: preset.quotas.D2.total,
    D3: preset.quotas.D3.total,
    D4: preset.quotas.D4.total,
  };
  const shortfalls: Record<DomainId, number> = {
    D1: Math.max(0, required.D1 - available.D1),
    D2: Math.max(0, required.D2 - available.D2),
    D3: Math.max(0, required.D3 - available.D3),
    D4: Math.max(0, required.D4 - available.D4),
  };

  const hasShortfall = DOMAIN_IDS.some((d) => shortfalls[d] > 0);
  if (hasShortfall) {
    throw new InsufficientBankError(
      shortfalls,
      available,
      required,
      args.mode,
      useTestFixtures
    );
  }

  // Pick per-domain items and assign hidden pilot flags strictly inside each domain's pilot quota.
  const taggedItems: Array<{ candidate: CandidateQuestionVersion; isPilot: boolean }> = [];

  for (const domainId of DOMAIN_IDS) {
    const quota = preset.quotas[domainId];
    const picked = pickFromDomainPool(poolsByDomain[domainId], quota.total, rng);
    const shuffledForPilot = seededShuffle(picked, rng);

    shuffledForPilot.forEach((candidate, idx) => {
      taggedItems.push({
        candidate,
        isPilot: idx < quota.pilot,
      });
    });
  }

  // Interleave across all domains using seeded shuffle.
  const interleaved = seededShuffle(taggedItems, rng);

  const items: AssembledExamItem[] = interleaved.map((entry, idx) => {
    const optionIds = entry.candidate.options.map((o) => o.id);
    const shuffledOptionIds = entry.candidate.allowOptionShuffle
      ? seededShuffle(optionIds, rng)
      : optionIds;

    return {
      position: idx + 1,
      questionVersionId: entry.candidate.id,
      questionId: entry.candidate.questionId,
      domainId: entry.candidate.domainId,
      taskId: entry.candidate.taskId,
      shuffledOptionIds,
      isPilot: entry.isPilot,
    };
  });

  return {
    mode: args.mode,
    seed: args.seed,
    quotas: preset.quotas,
    items,
    totalQuestions: preset.totalQuestions,
    scoredCount: preset.scoredCount,
    pilotCount: preset.pilotCount,
  };
}
