import { z } from "zod";
import { DOMAIN_IDS, isValidTaskForDomain, type DomainId } from "@/lib/exam/blueprint";

export const DomainIdSchema = z.enum(DOMAIN_IDS);
export const QuestionTypeSchema = z.enum(["single", "multiple"]);
export const DifficultySchema = z.enum(["easy", "medium", "hard"]);
export const QuestionStatusSchema = z.enum([
  "DRAFT",
  "SCHEMA_VALID",
  "TECHNICALLY_CHECKED",
  "HUMAN_REVIEW",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
  "QUARANTINED",
  "DEPRECATED",
]);

export const EvidenceSchema = z.object({
  sourceTitle: z.string().min(1),
  url: z.string().url(),
  relevantFact: z.string().min(1),
  capturedAt: z.string().optional(),
  verifiedAt: z.string().nullable().optional(),
  verificationStatus: z
    .enum(["unverified", "reachable", "content_checked", "failed"])
    .default("unverified"),
});

export const AnswerOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  explanation: z.string().min(1),
});

export const QuestionVersionContentSchema = z
  .object({
    examCode: z.literal("SAA-C03").default("SAA-C03"),
    guideRevision: z.string().min(1).default("1.1"),
    domainId: DomainIdSchema,
    taskId: z.string().min(1),
    topics: z.array(z.string()).default([]),
    awsServices: z.array(z.string()).default([]),
    requirementTags: z.array(z.string()).default([]),
    misconceptionTags: z.array(z.string()).default([]),
    difficulty: DifficultySchema,
    type: QuestionTypeSchema,
    stem: z.string().min(20),
    selectionCount: z.number().int().min(1),
    options: z.array(AnswerOptionSchema).min(4),
    correctOptionIds: z.array(z.string().min(1)).min(1),
    winningRationale: z.string().min(1),
    decidingRule: z.string().min(1),
    allowOptionShuffle: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (!isValidTaskForDomain(val.domainId as DomainId, val.taskId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["taskId"],
        message: `Task ${val.taskId} does not belong to domain ${val.domainId}`,
      });
    }

    const optionIds = val.options.map((o) => o.id);
    const uniqueOptionIds = new Set(optionIds);
    if (uniqueOptionIds.size !== optionIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Option IDs must be unique",
      });
    }

    const uniqueCorrectIds = new Set(val.correctOptionIds);
    if (uniqueCorrectIds.size !== val.correctOptionIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["correctOptionIds"],
        message: "correctOptionIds must not contain duplicates",
      });
    }

    for (const cid of val.correctOptionIds) {
      if (!uniqueOptionIds.has(cid)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctOptionIds"],
          message: `Correct option ID "${cid}" is not present in options`,
        });
      }
    }

    if (val.type === "single") {
      if (val.options.length !== 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Single-choice questions must have exactly 4 options",
        });
      }
      if (val.correctOptionIds.length !== 1 || val.selectionCount !== 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctOptionIds"],
          message:
            "Single-choice questions must have exactly 1 correct option and selectionCount = 1",
        });
      }
    } else {
      if (val.options.length < 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Multiple-response questions must have at least 5 options",
        });
      }
      if (val.correctOptionIds.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctOptionIds"],
          message:
            "Multiple-response questions must have at least 2 correct options",
        });
      }
      if (val.selectionCount !== val.correctOptionIds.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["selectionCount"],
          message:
            "selectionCount must match correctOptionIds.length for multiple-response questions",
        });
      }
    }
  });

export type AnswerOption = z.infer<typeof AnswerOptionSchema>;
export type EvidenceItem = z.infer<typeof EvidenceSchema>;
export type QuestionType = z.infer<typeof QuestionTypeSchema>;
export type Difficulty = z.infer<typeof DifficultySchema>;
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>;
export type QuestionVersionContent = z.infer<typeof QuestionVersionContentSchema>;
