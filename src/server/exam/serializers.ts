import type { DomainId } from "@/lib/exam/blueprint";
import type {
  ActiveExamItemView,
  ActiveExamOptionView,
  ActiveExamSessionView,
  DomainBreakdownEntry,
  ExamResultSummaryView,
  ExamReviewItemView,
  TaskBreakdownEntry,
  TypeBreakdownEntry,
} from "@/lib/schemas/exam";
import type { AnswerOption } from "@/lib/schemas/question";

export interface RawSessionWithItems {
  id: string;
  mode: string;
  examCode: string;
  guideRevision: string;
  status: string;
  useTestFixtures: boolean;
  totalQuestions: number;
  scoredCount: number;
  pilotCount: number;
  durationMinutes: number;
  startedAt: Date | null;
  deadlineAt: Date | null;
  submittedAt: Date | null;
  items: Array<{
    id: string;
    position: number;
    shuffledOptionIdsJson: string;
    isPilot: boolean;
    isCorrect: boolean | null;
    questionVersion: {
      id: string;
      version: number;
      domainId: string;
      taskId: string;
      difficulty: string;
      type: string;
      selectionCount: number;
      stem: string;
      optionsJson: string;
      correctOptionIdsJson: string;
      winningRationale: string;
      decidingRule: string;
      awsServicesJson: string;
      requirementTagsJson: string;
      misconceptionTagsJson: string;
      isTestFixture: boolean;
      evidences?: Array<{
        sourceTitle: string;
        url: string;
        relevantFact: string;
        verificationStatus: string;
        verifiedAt: Date | null;
      }>;
    };
    answer: {
      selectedOptionIdsJson: string;
      isFlagged: boolean;
      answerRevision: number;
    } | null;
  }>;
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * STRICT ALLOWLIST SERIALIZER for active exam sessions (Spec §3.4, §9, §13.2).
 * NEVER emits correctOptionIds, option explanations, winningRationale, decidingRule,
 * evidence, isPilot, or isCorrect.
 */
export function serializeActiveExamSession(
  session: RawSessionWithItems,
  serverNow: Date = new Date()
): ActiveExamSessionView {
  const sortedItems = [...session.items].sort((a, b) => a.position - b.position);

  const items: ActiveExamItemView[] = sortedItems.map((item) => {
    const allOptions = safeJsonParse<AnswerOption[]>(item.questionVersion.optionsJson, []);
    const optionMap = new Map(allOptions.map((o) => [o.id, o]));
    const shuffledIds = safeJsonParse<string[]>(item.shuffledOptionIdsJson, []);

    const orderedOptions: ActiveExamOptionView[] = shuffledIds
      .map((id) => optionMap.get(id))
      .filter((o): o is AnswerOption => Boolean(o))
      .map((o) => ({
        id: o.id,
        text: o.text,
      }));

    // Fallback if shuffledIds was empty for any reason
    const options =
      orderedOptions.length > 0
        ? orderedOptions
        : allOptions.map((o) => ({ id: o.id, text: o.text }));

    const selectedOptionIds = item.answer
      ? safeJsonParse<string[]>(item.answer.selectedOptionIdsJson, [])
      : [];

    return {
      sessionItemId: item.id,
      position: item.position,
      domainId: item.questionVersion.domainId as DomainId,
      taskId: item.questionVersion.taskId,
      type: item.questionVersion.type as "single" | "multiple",
      selectionCount: item.questionVersion.selectionCount,
      stem: item.questionVersion.stem,
      options,
      selectedOptionIds,
      isFlagged: item.answer?.isFlagged ?? false,
      answerRevision: item.answer?.answerRevision ?? 0,
    };
  });

  return {
    id: session.id,
    mode: session.mode as ActiveExamSessionView["mode"],
    examCode: session.examCode,
    guideRevision: session.guideRevision,
    status: session.status as ActiveExamSessionView["status"],
    useTestFixtures: session.useTestFixtures,
    totalQuestions: session.totalQuestions,
    durationMinutes: session.durationMinutes,
    startedAt: session.startedAt ? session.startedAt.toISOString() : null,
    deadlineAt: session.deadlineAt ? session.deadlineAt.toISOString() : null,
    submittedAt: session.submittedAt ? session.submittedAt.toISOString() : null,
    serverNow: serverNow.toISOString(),
    items,
  };
}

/**
 * Post-submission review serializer — MUST ONLY be called after session reaches terminal state.
 */
export function serializeExamReview(session: RawSessionWithItems): ExamReviewItemView[] {
  if (session.status !== "SUBMITTED" && session.status !== "TIMED_OUT") {
    throw new Error("Refusing to serialize exam review before session finalization.");
  }

  const sortedItems = [...session.items].sort((a, b) => a.position - b.position);

  return sortedItems.map((item) => {
    const qv = item.questionVersion;
    const allOptions = safeJsonParse<AnswerOption[]>(qv.optionsJson, []);
    const optionMap = new Map(allOptions.map((o) => [o.id, o]));
    const shuffledIds = safeJsonParse<string[]>(item.shuffledOptionIdsJson, []);
    const correctIds = safeJsonParse<string[]>(qv.correctOptionIdsJson, []);
    const correctSet = new Set(correctIds);
    const selectedIds = item.answer
      ? safeJsonParse<string[]>(item.answer.selectedOptionIdsJson, [])
      : [];
    const selectedSet = new Set(selectedIds);

    const orderedRaw = shuffledIds
      .map((id) => optionMap.get(id))
      .filter((o): o is AnswerOption => Boolean(o));
    const displayOptions = orderedRaw.length > 0 ? orderedRaw : allOptions;

    return {
      sessionItemId: item.id,
      questionVersionId: qv.id,
      version: qv.version,
      position: item.position,
      domainId: qv.domainId as DomainId,
      taskId: qv.taskId,
      difficulty: qv.difficulty,
      type: qv.type as "single" | "multiple",
      selectionCount: qv.selectionCount,
      stem: qv.stem,
      isPilot: item.isPilot,
      isFlagged: item.answer?.isFlagged ?? false,
      isCorrect: Boolean(item.isCorrect),
      isUnanswered: selectedIds.length === 0,
      isTestFixture: qv.isTestFixture,
      selectedOptionIds: selectedIds,
      correctOptionIds: correctIds,
      options: displayOptions.map((opt) => ({
        id: opt.id,
        text: opt.text,
        explanation: opt.explanation,
        isCorrect: correctSet.has(opt.id),
        isSelected: selectedSet.has(opt.id),
      })),
      winningRationale: qv.winningRationale,
      decidingRule: qv.decidingRule,
      awsServices: safeJsonParse<string[]>(qv.awsServicesJson, []),
      requirementTags: safeJsonParse<string[]>(qv.requirementTagsJson, []),
      misconceptionTags: safeJsonParse<string[]>(qv.misconceptionTagsJson, []),
      evidence: (qv.evidences ?? []).map((ev) => ({
        sourceTitle: ev.sourceTitle,
        url: ev.url,
        relevantFact: ev.relevantFact,
        verificationStatus: ev.verificationStatus,
        verifiedAt: ev.verifiedAt ? ev.verifiedAt.toISOString() : null,
      })),
    };
  });
}

export function serializeExamResultSummary(
  session: {
    id: string;
    mode: string;
    status: string;
    useTestFixtures: boolean;
    examCode: string;
    guideRevision: string;
    pilotCount: number;
    startedAt: Date | null;
    submittedAt: Date | null;
  },
  result: {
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
    domainBreakdownJson: string;
    taskBreakdownJson: string;
    typeBreakdownJson: string;
    readinessStatus: string;
    readinessNotes: string;
    gradingEngineVersion: string;
    computedAt: Date;
  }
): ExamResultSummaryView {
  return {
    sessionId: session.id,
    mode: session.mode,
    status: session.status,
    useTestFixtures: session.useTestFixtures,
    examCode: session.examCode,
    guideRevision: session.guideRevision,
    startedAt: session.startedAt ? session.startedAt.toISOString() : null,
    submittedAt: session.submittedAt ? session.submittedAt.toISOString() : null,
    rawCorrectAll: result.rawCorrectAll,
    rawTotalAll: result.rawTotalAll,
    rawPercentAll: result.rawPercentAll,
    simulatedScoredCorrect: result.simulatedScoredCorrect,
    simulatedScoredTotal: result.simulatedScoredTotal,
    simulatedScoredPercent: result.simulatedScoredPercent,
    pilotCount: session.pilotCount,
    timeUsedSeconds: result.timeUsedSeconds,
    timeRemainingSeconds: result.timeRemainingSeconds,
    avgSecondsPerQuestion: result.avgSecondsPerQuestion,
    flaggedCount: result.flaggedCount,
    unansweredCount: result.unansweredCount,
    domainBreakdown: safeJsonParse<DomainBreakdownEntry[]>(result.domainBreakdownJson, []),
    taskBreakdown: safeJsonParse<TaskBreakdownEntry[]>(result.taskBreakdownJson, []),
    typeBreakdown: safeJsonParse<TypeBreakdownEntry[]>(result.typeBreakdownJson, []),
    readinessStatus: result.readinessStatus as ExamResultSummaryView["readinessStatus"],
    readinessNotes: result.readinessNotes,
    gradingEngineVersion: result.gradingEngineVersion,
    computedAt: result.computedAt.toISOString(),
  };
}
