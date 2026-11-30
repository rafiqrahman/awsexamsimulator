import {
  EvidenceSchema,
  QuestionVersionContentSchema,
  type EvidenceItem,
  type QuestionVersionContent,
} from "@/lib/schemas/question";

export interface QualityCheckIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
}

export interface QuestionQualityReport {
  schemaValid: boolean;
  canApprove: boolean;
  issues: QualityCheckIssue[];
}

const EXTREME_WORDS_REGEX = /\b(always|never|only|all of the above|none of the above)\b/i;

/**
 * Runs schema + semantic consistency + cue + evidence checks (Spec §6.5 & §8.1).
 */
export function evaluateQuestionQuality(args: {
  content: unknown;
  evidences: EvidenceItem[];
}): QuestionQualityReport {
  const issues: QualityCheckIssue[] = [];

  const parsed = QuestionVersionContentSchema.safeParse(args.content);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        severity: "error",
        code: "SCHEMA_INVALID",
        message: `${issue.path.join(".") || "question"}: ${issue.message}`,
      });
    }
    return {
      schemaValid: false,
      canApprove: false,
      issues,
    };
  }

  const data: QuestionVersionContent = parsed.data;

  // Duplicate option texts check
  const normalizedOptionTexts = new Set<string>();
  for (const opt of data.options) {
    const norm = opt.text.trim().toLowerCase();
    if (normalizedOptionTexts.has(norm)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_OPTION_TEXT",
        message: `Duplicate option text detected: "${opt.text.slice(0, 60)}"`,
      });
    }
    normalizedOptionTexts.add(norm);
  }

  // Stem consistency for multiple response ("Select TWO" etc.)
  if (data.type === "multiple") {
    const countWords: Record<number, RegExp> = {
      2: /\b(two|2)\b/i,
      3: /\b(three|3)\b/i,
      4: /\b(four|4)\b/i,
    };
    const expectedRegex = countWords[data.selectionCount];
    if (expectedRegex && !expectedRegex.test(data.stem)) {
      issues.push({
        severity: "warning",
        code: "MISSING_SELECTION_COUNT_IN_STEM",
        message: `Multiple-response stem should explicitly mention choosing ${data.selectionCount} options.`,
      });
    }
  }

  // Option-length clue heuristic (Spec §6.3)
  const correctSet = new Set(data.correctOptionIds);
  const correctAvgLen =
    data.options
      .filter((o) => correctSet.has(o.id))
      .reduce((acc, o) => acc + o.text.length, 0) / Math.max(1, data.correctOptionIds.length);
  const wrongOptions = data.options.filter((o) => !correctSet.has(o.id));
  const wrongAvgLen =
    wrongOptions.reduce((acc, o) => acc + o.text.length, 0) / Math.max(1, wrongOptions.length);

  if (wrongAvgLen > 0 && correctAvgLen / wrongAvgLen > 2.0) {
    issues.push({
      severity: "warning",
      code: "OPTION_LENGTH_CUE",
      message:
        "Correct option(s) are more than 2x longer than distractors on average; review for unintentional length clues.",
    });
  }

  for (const opt of data.options) {
    if (EXTREME_WORDS_REGEX.test(opt.text)) {
      issues.push({
        severity: "warning",
        code: "EXTREME_WORD_CUE",
        message: `Option "${opt.id}" contains an extreme/clue phrase ("always/never/all of the above"); verify wording is technically warranted.`,
      });
    }
  }

  // Evidence check (mandatory before APPROVED per Spec §8.1)
  const validEvidences = args.evidences.filter(
    (e) => EvidenceSchema.safeParse(e).success
  );
  if (validEvidences.length === 0) {
    issues.push({
      severity: "error",
      code: "EVIDENCE_REQUIRED",
      message: "At least one official AWS reference citation is required before approval.",
    });
  }

  const hasErrors = issues.some((i) => i.severity === "error");
  return {
    schemaValid: !issues.some(
      (i) => i.code === "SCHEMA_INVALID" || i.code === "DUPLICATE_OPTION_TEXT"
    ),
    canApprove: !hasErrors,
    issues,
  };
}
