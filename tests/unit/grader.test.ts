import { describe, expect, it } from "vitest";
import {
  gradeExamSession,
  isAnswerCorrect,
  type GradableItemInput,
} from "@/lib/scoring/grader";

describe("Deterministic Grading Engine", () => {
  it("grades single-choice questions by exact stable option ID", () => {
    expect(isAnswerCorrect("single", ["opt-2"], ["opt-2"])).toBe(true);
    expect(isAnswerCorrect("single", ["opt-1"], ["opt-2"])).toBe(false);
    expect(isAnswerCorrect("single", [], ["opt-2"])).toBe(false);
    expect(isAnswerCorrect("single", ["opt-1", "opt-2"], ["opt-2"])).toBe(false);
  });

  it("grades multiple-response questions with exact-set matching only (no partial credit)", () => {
    expect(isAnswerCorrect("multiple", ["o2", "o1"], ["o1", "o2"])).toBe(true);
    expect(isAnswerCorrect("multiple", ["o1"], ["o1", "o2"])).toBe(false);
    expect(isAnswerCorrect("multiple", ["o1", "o2", "o3"], ["o1", "o2"])).toBe(false);
    expect(isAnswerCorrect("multiple", ["o1", "o3"], ["o1", "o2"])).toBe(false);
    expect(isAnswerCorrect("multiple", [], ["o1", "o2"])).toBe(false);
  });

  it("computes separate all-65 primary and simulated-50 scored metrics accurately without fake AWS scale", () => {
    const items: GradableItemInput[] = [];
    const quotas = [
      { domain: "D1" as const, task: "1.1", scored: 15, pilot: 4 },
      { domain: "D2" as const, task: "2.1", scored: 13, pilot: 4 },
      { domain: "D3" as const, task: "3.1", scored: 12, pilot: 4 },
      { domain: "D4" as const, task: "4.1", scored: 10, pilot: 3 },
    ];

    let idx = 1;
    for (const q of quotas) {
      for (let i = 0; i < q.scored; i += 1) {
        // Answer 40 of 50 scored correctly (all except last 2 of D1..D4 => wait let's control explicitly)
        const correct = i < q.scored - 2; // 13 + 11 + 10 + 8 = 42 / 50 = 84.0%
        items.push({
          sessionItemId: `item-${idx++}`,
          domainId: q.domain,
          taskId: q.task,
          type: "single",
          isPilot: false,
          correctOptionIds: ["a"],
          selectedOptionIds: correct ? ["a"] : i === q.scored - 1 ? [] : ["b"],
          isFlagged: i === 0,
        });
      }
      for (let i = 0; i < q.pilot; i += 1) {
        // Answer all 15 pilot incorrectly so all-65 = 42/65 = 64.6%, simulated-50 = 42/50 = 84.0%
        items.push({
          sessionItemId: `item-${idx++}`,
          domainId: q.domain,
          taskId: q.task,
          type: "multiple",
          isPilot: true,
          correctOptionIds: ["a", "b"],
          selectedOptionIds: ["a"], // partial = incorrect
          isFlagged: false,
        });
      }
    }

    const result = gradeExamSession({
      items,
      durationMinutes: 130,
      timeUsedSeconds: 5400,
      isFullSimulation: true,
      useTestFixtures: false,
    });

    expect(result.rawTotalAll).toBe(65);
    expect(result.rawCorrectAll).toBe(42);
    expect(result.rawPercentAll).toBe(64.6);

    expect(result.simulatedScoredTotal).toBe(50);
    expect(result.simulatedScoredCorrect).toBe(42);
    expect(result.simulatedScoredPercent).toBe(84);

    expect(result.flaggedCount).toBe(4);
    expect(result.unansweredCount).toBe(4);
    expect(result.timeUsedSeconds).toBe(5400);
    expect(result.timeRemainingSeconds).toBe(130 * 60 - 5400);

    // Readiness note never claims an official AWS scaled score pass
    expect(result.readinessStatus).toBe("emerging");
    expect(result.readinessNotes).not.toMatch(/guaranteed pass|scaled score.*720/i);
  });
});
