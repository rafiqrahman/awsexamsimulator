import { z } from "zod";
import { DOMAIN_IDS, type DomainId } from "@/lib/exam/blueprint";

export const ExamModeSchema = z.enum(["strict_full", "practice_30", "practice_15"]);

export const ExamSessionStatusSchema = z.enum([
  "CREATED",
  "READY",
  "IN_PROGRESS",
  "SUBMITTED",
  "TIMED_OUT",
  "ABORTED",
]);

export const CreateExamRequestSchema = z.object({
  mode: ExamModeSchema.default("strict_full"),
  seed: z.string().min(1).max(128).optional(),
  allowRepeats: z.boolean().default(false),
  /**
   * Explicitly opt-in to run M1 engine verification against synthetic test fixtures.
   * Default is false: production exams strictly require real APPROVED non-fixture questions.
   */
  useTestFixtures: z.boolean().default(false),
});

export const SaveAnswerRequestSchema = z.object({
  selectedOptionIds: z.array(z.string().min(1)).max(10).optional(),
  isFlagged: z.boolean().optional(),
  answerRevision: z.number().int().min(1),
  timeSpentDeltaSeconds: z.number().int().min(0).max(3600).optional(),
});

export const SubmitExamRequestSchema = z.object({
  reason: z.enum(["user_submit", "timeout"]).default("user_submit"),
});

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    retryable: boolean;
  };
}

/**
 * Sanitized option view sent during an active exam.
 * Notice: `explanation` is intentionally absent from this type.
 */
export interface ActiveExamOptionView {
  id: string;
  text: string;
}

/**
 * Sanitized exam item sent during an active exam.
 * Notice: `correctOptionIds`, `winningRationale`, `decidingRule`, `evidence`, `isPilot`,
 * and `isCorrect` are intentionally excluded from this type.
 */
export interface ActiveExamItemView {
  sessionItemId: string;
  position: number;
  domainId: DomainId;
  taskId: string;
  type: "single" | "multiple";
  selectionCount: number;
  stem: string;
  options: ActiveExamOptionView[];
  selectedOptionIds: string[];
  isFlagged: boolean;
  answerRevision: number;
}

export interface ActiveExamSessionView {
  id: string;
  mode: z.infer<typeof ExamModeSchema>;
  examCode: string;
  guideRevision: string;
  status: z.infer<typeof ExamSessionStatusSchema>;
  useTestFixtures: boolean;
  totalQuestions: number;
  durationMinutes: number;
  startedAt: string | null;
  deadlineAt: string | null;
  submittedAt: string | null;
  serverNow: string;
  items: ActiveExamItemView[];
}

export interface DomainBreakdownEntry {
  domainId: DomainId;
  domainTitle: string;
  weightPercent: number;
  allCorrect: number;
  allTotal: number;
  allPercent: number;
  scoredCorrect: number;
  scoredTotal: number;
  scoredPercent: number;
  sampleSizeCaution: boolean;
}

export interface TaskBreakdownEntry {
  taskId: string;
  domainId: DomainId;
  taskTitle: string;
  correct: number;
  total: number;
  percent: number;
}

export interface TypeBreakdownEntry {
  type: "single" | "multiple";
  correct: number;
  total: number;
  percent: number;
}

export interface ExamResultSummaryView {
  sessionId: string;
  mode: string;
  status: string;
  useTestFixtures: boolean;
  examCode: string;
  guideRevision: string;
  startedAt: string | null;
  submittedAt: string | null;
  rawCorrectAll: number;
  rawTotalAll: number;
  rawPercentAll: number;
  simulatedScoredCorrect: number;
  simulatedScoredTotal: number;
  simulatedScoredPercent: number;
  pilotCount: number;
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
  computedAt: string;
}

export interface ReviewOptionView {
  id: string;
  text: string;
  explanation: string;
  isCorrect: boolean;
  isSelected: boolean;
}

export interface ReviewEvidenceView {
  sourceTitle: string;
  url: string;
  relevantFact: string;
  verificationStatus: string;
  verifiedAt: string | null;
}

export interface ExamReviewItemView {
  sessionItemId: string;
  questionVersionId: string;
  version: number;
  position: number;
  domainId: DomainId;
  taskId: string;
  difficulty: string;
  type: "single" | "multiple";
  selectionCount: number;
  stem: string;
  isPilot: boolean;
  isFlagged: boolean;
  isCorrect: boolean;
  isUnanswered: boolean;
  isTestFixture: boolean;
  selectedOptionIds: string[];
  correctOptionIds: string[];
  options: ReviewOptionView[];
  winningRationale: string;
  decidingRule: string;
  awsServices: string[];
  requirementTags: string[];
  misconceptionTags: string[];
  evidence: ReviewEvidenceView[];
}

export const DOMAIN_ID_LIST = DOMAIN_IDS;
