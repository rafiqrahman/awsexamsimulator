import { describe, expect, it } from "vitest";
import {
  computeClockOffsetMs,
  computeRemainingMs,
  formatDurationHMS,
  isDeadlineExpired,
} from "@/lib/time/clock";
import { QuestionVersionContentSchema } from "@/lib/schemas/question";

describe("Clock & Deadline Utilities", () => {
  it("computes remaining time from deadline with clock offset correction", () => {
    const serverNow = "2026-11-28T10:00:00.000Z";
    const deadline = "2026-11-28T12:10:00.000Z"; // +130 minutes
    // Suppose client device clock was moved backward by 10 minutes
    const clientNow = Date.parse("2026-11-28T09:50:00.000Z");
    const offset = computeClockOffsetMs(serverNow, clientNow);
    expect(offset).toBe(10 * 60_000);

    const remaining = computeRemainingMs(deadline, clientNow, offset);
    expect(remaining).toBe(130 * 60_000);
    expect(formatDurationHMS(remaining / 1000)).toBe("02:10:00");
  });

  it("clamps expired deadlines to 0 and detects expiration accurately", () => {
    const deadline = new Date("2026-11-28T12:10:00.000Z");
    expect(isDeadlineExpired(deadline, new Date("2026-11-28T12:09:59.000Z"))).toBe(false);
    expect(isDeadlineExpired(deadline, new Date("2026-11-28T12:10:00.000Z"))).toBe(true);
    expect(computeRemainingMs(deadline.toISOString(), Date.parse("2026-11-28T12:15:00.000Z"), 0)).toBe(
      0
    );
  });
});

describe("Question Schema Validation", () => {
  it("validates single-choice and multiple-response constraints and domain/task alignment", () => {
    const badTask = QuestionVersionContentSchema.safeParse({
      domainId: "D1",
      taskId: "4.1", // D4 task inside D1
      difficulty: "medium",
      type: "single",
      stem: "A valid length architectural scenario stem for testing schema validation rules.",
      selectionCount: 1,
      options: [
        { id: "o1", text: "A", explanation: "Why A" },
        { id: "o2", text: "B", explanation: "Why B" },
        { id: "o3", text: "C", explanation: "Why C" },
        { id: "o4", text: "D", explanation: "Why D" },
      ],
      correctOptionIds: ["o1"],
      winningRationale: "A wins",
      decidingRule: "Rule",
    });
    expect(badTask.success).toBe(false);

    const badMulti = QuestionVersionContentSchema.safeParse({
      domainId: "D2",
      taskId: "2.1",
      difficulty: "medium",
      type: "multiple",
      stem: "A valid length architectural scenario stem requiring two correct answers from five options.",
      selectionCount: 2,
      options: [
        { id: "o1", text: "A", explanation: "Why A" },
        { id: "o2", text: "B", explanation: "Why B" },
        { id: "o3", text: "C", explanation: "Why C" },
        { id: "o4", text: "D", explanation: "Why D" },
      ], // only 4 options — invalid for multiple!
      correctOptionIds: ["o1", "o2"],
      winningRationale: "A and B win",
      decidingRule: "Rule",
    });
    expect(badMulti.success).toBe(false);
  });
});
