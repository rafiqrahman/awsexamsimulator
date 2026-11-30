import { describe, expect, it } from "vitest";
import {
  computeHamiltonQuotas,
  DOMAIN_IDS,
  FULL_EXAM_QUOTAS,
  type DomainId,
} from "@/lib/exam/blueprint";
import {
  assembleExam,
  InsufficientBankError,
  type CandidateQuestionVersion,
} from "@/lib/exam/assembly";
import { buildSyntheticTestFixtures } from "@/server/fixtures/synthetic-bank";

function makeCandidatesFromFixtures(): CandidateQuestionVersion[] {
  return buildSyntheticTestFixtures().map((f, idx) => ({
    id: `qv-${idx + 1}`,
    questionId: `q-${idx + 1}`,
    version: 1,
    domainId: f.domainId,
    taskId: f.taskId,
    difficulty: f.difficulty,
    type: f.type,
    selectionCount: f.selectionCount,
    options: f.options,
    correctOptionIds: f.correctOptionIds,
    status: "APPROVED",
    isTestFixture: true,
    allowOptionShuffle: true,
    exposureCount: 0,
  }));
}

describe("Exam Blueprint & Assembly Engine", () => {
  it("enforces exact 65-question full exam domain quotas (19/17/16/13) and 50/15 scored/pilot split", () => {
    const candidates = makeCandidatesFromFixtures();
    const assembled = assembleExam({
      mode: "strict_full",
      candidates,
      seed: "deterministic-seed-001",
      useTestFixtures: true,
    });

    expect(assembled.totalQuestions).toBe(65);
    expect(assembled.scoredCount).toBe(50);
    expect(assembled.pilotCount).toBe(15);
    expect(assembled.items).toHaveLength(65);

    const totalByDomain: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };
    const scoredByDomain: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };
    const pilotByDomain: Record<DomainId, number> = { D1: 0, D2: 0, D3: 0, D4: 0 };

    const seenQuestionIds = new Set<string>();
    for (const item of assembled.items) {
      expect(seenQuestionIds.has(item.questionId)).toBe(false);
      seenQuestionIds.add(item.questionId);

      totalByDomain[item.domainId] += 1;
      if (item.isPilot) {
        pilotByDomain[item.domainId] += 1;
      } else {
        scoredByDomain[item.domainId] += 1;
      }
    }

    expect(totalByDomain).toEqual({ D1: 19, D2: 17, D3: 16, D4: 13 });
    expect(scoredByDomain).toEqual({ D1: 15, D2: 13, D3: 12, D4: 10 });
    expect(pilotByDomain).toEqual({ D1: 4, D2: 4, D3: 4, D4: 3 });

    // Confirm positions are strictly 1..65
    expect(assembled.items.map((i) => i.position)).toEqual(
      Array.from({ length: 65 }, (_, i) => i + 1)
    );
  });

  it("produces exact repeatable assembly for identical seed and preserves option IDs during shuffle", () => {
    const candidates = makeCandidatesFromFixtures();
    const run1 = assembleExam({
      mode: "strict_full",
      candidates,
      seed: "repeat-seed-abc",
      useTestFixtures: true,
    });
    const run2 = assembleExam({
      mode: "strict_full",
      candidates,
      seed: "repeat-seed-abc",
      useTestFixtures: true,
    });

    expect(run1.items).toEqual(run2.items);

    const candidateById = new Map(candidates.map((c) => [c.id, c]));
    for (const item of run1.items) {
      const source = candidateById.get(item.questionVersionId)!;
      expect(new Set(item.shuffledOptionIds)).toEqual(
        new Set(source.options.map((o) => o.id))
      );
      for (const cid of source.correctOptionIds) {
        expect(item.shuffledOptionIds).toContain(cid);
      }
    }
  });

  it("apportions short presets (15 and 30) via largest-remainder Hamilton method with 0 pilot items", () => {
    const q15 = computeHamiltonQuotas(15);
    const sum15 = DOMAIN_IDS.reduce((acc, d) => acc + q15[d].total, 0);
    expect(sum15).toBe(15);
    expect(DOMAIN_IDS.reduce((acc, d) => acc + q15[d].pilot, 0)).toBe(0);
    // 15 * 0.30=4.5, 0.26=3.9, 0.24=3.6, 0.20=3.0 => floors 4,3,3,3 (sum 13), +1 to D2(.9) and D3(.6) => 4,4,4,3
    expect(q15.D1.total).toBe(4);
    expect(q15.D2.total).toBe(4);
    expect(q15.D3.total).toBe(4);
    expect(q15.D4.total).toBe(3);

    const q30 = computeHamiltonQuotas(30);
    const sum30 = DOMAIN_IDS.reduce((acc, d) => acc + q30[d].total, 0);
    expect(sum30).toBe(30);
    expect(DOMAIN_IDS.reduce((acc, d) => acc + q30[d].pilot, 0)).toBe(0);
    // 30 * 0.30=9.0, 0.26=7.8, 0.24=7.2, 0.20=6.0 => 9,8,7,6
    expect(q30.D1.total).toBe(9);
    expect(q30.D2.total).toBe(8);
    expect(q30.D3.total).toBe(7);
    expect(q30.D4.total).toBe(6);
  });

  it("throws InsufficientBankError with exact domain shortfalls when bank is short or contains only drafts/fixtures", () => {
    const fixtureCandidates = makeCandidatesFromFixtures();

    // Production mode must reject fixture items and report exact full shortfalls
    let caught: unknown;
    try {
      assembleExam({
        mode: "strict_full",
        candidates: fixtureCandidates,
        seed: "prod-fail",
        useTestFixtures: false,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(InsufficientBankError);
    const err = caught as InsufficientBankError;
    expect(err.code).toBe("INSUFFICIENT_APPROVED_ITEMS");
    expect(err.shortfalls).toEqual({
      D1: FULL_EXAM_QUOTAS.D1.total,
      D2: FULL_EXAM_QUOTAS.D2.total,
      D3: FULL_EXAM_QUOTAS.D3.total,
      D4: FULL_EXAM_QUOTAS.D4.total,
    });
  });

  it("never includes unapproved drafts even if enough draft items exist", () => {
    const draftCandidates = makeCandidatesFromFixtures().map((c) => ({
      ...c,
      isTestFixture: false,
      status: "DRAFT" as const,
    }));

    expect(() =>
      assembleExam({
        mode: "strict_full",
        candidates: draftCandidates,
        seed: "drafts-blocked",
        useTestFixtures: false,
      })
    ).toThrow(InsufficientBankError);
  });
});
