import {
  DOMAIN_IDS,
  DOMAINS,
  TASK_BY_ID,
  type DomainId,
} from "@/lib/exam/blueprint";
import type {
  DomainBreakdownEntry,
  TaskBreakdownEntry,
  TypeBreakdownEntry,
} from "@/lib/schemas/exam";
import type { QuestionType } from "@/lib/schemas/question";

export const GRADING_ENGINE_VERSION = "1.0.0";

export interface GradableItemInput {
  sessionItemId: string;
  domainId: DomainId;
  taskId: string;
  type: QuestionType;
  isPilot: boolean;
  correctOptionIds: string[];
  selectedOptionIds: string[];
  isFlagged: boolean;
}

export interface GradedItemResult {
  sessionItemId: string;
  isCorrect: boolean;
  isUnanswered: boolean;
}

export interface GradeExamOutput {
  itemResults: GradedItemResult[];
  rawCorrectAll: number;
  rawTotalAll: number;
  rawPercentAll: number;
  simulatedScoredCorrect: number;
  simulatedScoredTotal: number;
  simulatedScoredPercent: number;
  timeUsedSeconds: number;
  timeRemainingSeconds: number;
  avgSecondsPerQuestion: number;
  flaggedCount: number;
  unansweredCount: number;
  domainBreakdown: DomainBreakdownEntry[];
  taskBreakdown: TaskBreakdownEntry[];
  typeBreakdown: TypeBreakdownEntry[];
  readinessStatus: "emerging" | "developing" | "consistent" | "insufficient_data";
  readinessNotes: string;
  gradingEngineVersion: string;
}

/**
 * Strict deterministic grading (Spec §10.3):
 * - Single choice: exact match of single stable ID.
 * - Multiple response: exact-set match only (all correct, zero incorrect; NO partial credit).
 * - Unanswered: incorrect; no negative penalty.
 */
export function isAnswerCorrect(
  type: QuestionType,
  selectedOptionIds: readonly string[],
  correctOptionIds: readonly string[]
): boolean {
  if (selectedOptionIds.length === 0 || correctOptionIds.length === 0) {
    return false;
  }

  const selectedSet = new Set(selectedOptionIds);
  const correctSet = new Set(correctOptionIds);

  if (type === "single") {
    if (selectedSet.size !== 1 || correctSet.size !== 1) return false;
    const [selected] = selectedSet;
    return selected !== undefined && correctSet.has(selected);
  }

  // Exact-set equality for multiple response
  if (selectedSet.size !== correctSet.size) return false;
  for (const id of correctSet) {
    if (!selectedSet.has(id)) return false;
  }
  return true;
}

function roundPct(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 1000) / 10;
}

export function gradeExamSession(args: {
  items: GradableItemInput[];
  durationMinutes: number;
  timeUsedSeconds: number;
  isFullSimulation: boolean;
  useTestFixtures: boolean;
}): GradeExamOutput {
  const totalDurationSeconds = Math.max(0, args.durationMinutes * 60);
  const timeUsedSeconds = Math.max(
    0,
    Math.min(totalDurationSeconds, Math.round(args.timeUsedSeconds))
  );
  const timeRemainingSeconds = Math.max(0, totalDurationSeconds - timeUsedSeconds);

  const itemResults: GradedItemResult[] = [];
  let rawCorrectAll = 0;
  let simulatedScoredCorrect = 0;
  let simulatedScoredTotal = 0;
  let flaggedCount = 0;
  let unansweredCount = 0;

  const domainMap = new Map<
    DomainId,
    { allCorrect: number; allTotal: number; scoredCorrect: number; scoredTotal: number }
  >();
  for (const d of DOMAIN_IDS) {
    domainMap.set(d, { allCorrect: 0, allTotal: 0, scoredCorrect: 0, scoredTotal: 0 });
  }

  const taskMap = new Map<
    string,
    { taskId: string; domainId: DomainId; correct: number; total: number }
  >();

  const typeMap: Record<QuestionType, { correct: number; total: number }> = {
    single: { correct: 0, total: 0 },
    multiple: { correct: 0, total: 0 },
  };

  for (const item of args.items) {
    const isUnanswered = item.selectedOptionIds.length === 0;
    const correct = isAnswerCorrect(
      item.type,
      item.selectedOptionIds,
      item.correctOptionIds
    );

    itemResults.push({
      sessionItemId: item.sessionItemId,
      isCorrect: correct,
      isUnanswered,
    });

    if (correct) rawCorrectAll += 1;
    if (item.isFlagged) flaggedCount += 1;
    if (isUnanswered) unansweredCount += 1;

    const dStat = domainMap.get(item.domainId)!;
    dStat.allTotal += 1;
    if (correct) dStat.allCorrect += 1;

    if (!item.isPilot) {
      simulatedScoredTotal += 1;
      dStat.scoredTotal += 1;
      if (correct) {
        simulatedScoredCorrect += 1;
        dStat.scoredCorrect += 1;
      }
    }

    const tStat = taskMap.get(item.taskId) ?? {
      taskId: item.taskId,
      domainId: item.domainId,
      correct: 0,
      total: 0,
    };
    tStat.total += 1;
    if (correct) tStat.correct += 1;
    taskMap.set(item.taskId, tStat);

    typeMap[item.type].total += 1;
    if (correct) typeMap[item.type].correct += 1;
  }

  const rawTotalAll = args.items.length;
  const rawPercentAll = roundPct(rawCorrectAll, rawTotalAll);
  const simulatedScoredPercent = roundPct(simulatedScoredCorrect, simulatedScoredTotal);
  const avgSecondsPerQuestion =
    rawTotalAll > 0 ? Math.round((timeUsedSeconds / rawTotalAll) * 10) / 10 : 0;

  const domainBreakdown: DomainBreakdownEntry[] = DOMAIN_IDS.map((domainId) => {
    const stat = domainMap.get(domainId)!;
    const blueprint = DOMAINS[domainId];
    return {
      domainId,
      domainTitle: blueprint.title,
      weightPercent: blueprint.weightPercent,
      allCorrect: stat.allCorrect,
      allTotal: stat.allTotal,
      allPercent: roundPct(stat.allCorrect, stat.allTotal),
      scoredCorrect: stat.scoredCorrect,
      scoredTotal: stat.scoredTotal,
      scoredPercent: roundPct(stat.scoredCorrect, stat.scoredTotal),
      sampleSizeCaution: stat.allTotal < 10,
    };
  });

  const taskBreakdown: TaskBreakdownEntry[] = Array.from(taskMap.values())
    .sort((a, b) => a.taskId.localeCompare(b.taskId, undefined, { numeric: true }))
    .map((entry) => ({
      taskId: entry.taskId,
      domainId: entry.domainId,
      taskTitle: TASK_BY_ID[entry.taskId]?.title ?? `Task ${entry.taskId}`,
      correct: entry.correct,
      total: entry.total,
      percent: roundPct(entry.correct, entry.total),
    }));

  const typeBreakdown: TypeBreakdownEntry[] = (["single", "multiple"] as const).map(
    (type) => ({
      type,
      correct: typeMap[type].correct,
      total: typeMap[type].total,
      percent: roundPct(typeMap[type].correct, typeMap[type].total),
    })
  );

  // Transparent, unofficial practice readiness indicator (Spec §5.3 & §10.3).
  // NEVER computes or implies an official AWS scaled score (720 != 72%).
  let readinessStatus: GradeExamOutput["readinessStatus"];
  let readinessNotes: string;

  if (args.useTestFixtures) {
    readinessStatus = "insufficient_data";
    readinessNotes =
      "Synthetic test-fixture session (engine verification only). Readiness cannot be estimated from synthetic fixtures; assemble exams from human-approved production questions.";
  } else if (!args.isFullSimulation || rawTotalAll < 65) {
    readinessStatus = "insufficient_data";
    readinessNotes =
      "Custom short practice set. Complete full 65-question unseen-heavy simulations to evaluate practice readiness. Note: AWS's 720 passing score is a proprietary scaled score, not 72% raw.";
  } else {
    const minDomainPct = Math.min(...domainBreakdown.map((d) => d.allPercent));
    if (rawPercentAll >= 80 && minDomainPct >= 70) {
      readinessStatus = "consistent";
      readinessNotes =
        "Meets unofficial single-session target (>=80% overall, >=70% in every domain). Confirm across multiple unseen-heavy full mocks. This is a self-imposed practice benchmark, not an official AWS pass guarantee.";
    } else if (rawPercentAll >= 65) {
      readinessStatus = "developing";
      readinessNotes =
        "Developing proficiency (65%–79% raw or a domain below 70%). Focus review on weaker domains and architectural trade-offs. Not an official AWS scaled score.";
    } else {
      readinessStatus = "emerging";
      readinessNotes =
        "Emerging baseline (<65% raw). Review missed scenarios by requirement constraints before taking another full timed simulation. Not an official AWS scaled score.";
    }
  }

  return {
    itemResults,
    rawCorrectAll,
    rawTotalAll,
    rawPercentAll,
    simulatedScoredCorrect,
    simulatedScoredTotal,
    simulatedScoredPercent,
    timeUsedSeconds,
    timeRemainingSeconds,
    avgSecondsPerQuestion,
    flaggedCount,
    unansweredCount,
    domainBreakdown,
    taskBreakdown,
    typeBreakdown,
    readinessStatus,
    readinessNotes,
    gradingEngineVersion: GRADING_ENGINE_VERSION,
  };
}
