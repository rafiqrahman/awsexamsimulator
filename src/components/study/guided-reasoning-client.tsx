"use client";

import * as React from "react";
import { CheckCircle2, HelpCircle, Lightbulb, Sparkles } from "lucide-react";
import type { StudyQuestionItemView } from "@/server/study/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const PRIORITIES = [
  "Security & Least Privilege",
  "Resilience / High Availability / RTO-RPO",
  "Performance & Low Latency",
  "Cost Optimization & Minimal Ops Overhead",
];

export function GuidedReasoningClient({
  items,
  usingDemo,
}: {
  items: StudyQuestionItemView[];
  usingDemo: boolean;
}) {
  const [index, setIndex] = React.useState(0);
  const [stage, setStage] = React.useState<1 | 2 | 3>(1);
  const [priority, setPriority] = React.useState("");
  const [reasoning, setReasoning] = React.useState("");
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [coachHint, setCoachHint] = React.useState<{
    source: string;
    guidance: string;
    followUpQuestion: string;
  } | null>(null);
  const [result, setResult] = React.useState<{
    isCorrect: boolean;
    winningRationale: string;
    decidingRule: string;
    tradeOffSummary: { whatIfPrompt: string };
    options: Array<{
      id: string;
      text: string;
      explanation: string;
      isCorrect: boolean;
      isSelected: boolean;
    }>;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const current = items[index];

  async function requestHint() {
    if (!current) return;
    setBusy(true);
    try {
      const res = await fetch("/api/study/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionVersionId: current.questionVersionId,
          selectedOptionIds: selectedIds,
          userReasoning: reasoning,
          stage: "hint",
        }),
      });
      if (res.ok) {
        setCoachHint(await res.json());
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitGuidedAnswer() {
    if (!current || selectedIds.length === 0) return;
    setBusy(true);
    try {
      const res = await fetch("/api/study/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionVersionId: current.questionVersionId,
          selectedOptionIds: selectedIds,
          reasoningStage: {
            identifiedPriority: priority,
            learnerReasoning: reasoning,
          },
        }),
      });
      if (res.ok) {
        setResult(await res.json());
        setStage(3);
      }
    } finally {
      setBusy(false);
    }
  }

  function nextScenario() {
    setIndex((i) => (i + 1 < items.length ? i + 1 : 0));
    setStage(1);
    setPriority("");
    setReasoning("");
    setSelectedIds([]);
    setCoachHint(null);
    setResult(null);
  }

  if (!current) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-slate-600">
          No scenarios available for Guided Reasoning yet.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Guided Reasoning Mode</h1>
          <Badge variant="default">3-Stage Architectural Coaching</Badge>
          {usingDemo && <Badge variant="warning">Demo Draft Examples</Badge>}
        </div>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Train exam judgment by spotting dominant constraints before looking at answer options.
          Works fully offline with static prompts, or uses your configured AI Tutor if unlocked.
        </p>
      </div>

      {/* Stage Stepper */}
      <div className="flex flex-wrap gap-2 text-xs">
        <Badge variant={stage === 1 ? "default" : "secondary"}>
          1. Identify Constraints (Options Hidden)
        </Badge>
        <Badge variant={stage === 2 ? "default" : "secondary"}>
          2. Eliminate & Select
        </Badge>
        <Badge variant={stage === 3 ? "default" : "secondary"}>
          3. Trade-Off Breakdown & What-If
        </Badge>
      </div>

      <Card data-testid="guided-card">
        <CardHeader>
          <CardTitle className="text-base">
            Scenario {index + 1} of {items.length} — {current.domainId} / Task {current.taskId}
          </CardTitle>
          <CardDescription>{current.taskTitle}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <p className="whitespace-pre-wrap text-base leading-7">{current.stem}</p>

          {/* STAGE 1: Options intentionally hidden */}
          {stage === 1 && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <p className="text-sm font-semibold">
                Step 1: Before seeing the options, what is the primary requirement?
              </p>
              <div className="flex flex-wrap gap-2">
                {PRIORITIES.map((p) => (
                  <Button
                    key={p}
                    type="button"
                    size="sm"
                    variant={priority === p ? "primary" : "outline"}
                    onClick={() => setPriority(p)}
                  >
                    {p}
                  </Button>
                ))}
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-medium">
                  Which AWS pattern or service comes to mind and why? (optional)
                </span>
                <textarea
                  rows={2}
                  value={reasoning}
                  onChange={(e) => setReasoning(e.target.value)}
                  placeholder="e.g., Need Multi-AZ automated failover without manual promotion..."
                  data-testid="guided-reasoning-input"
                  className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <Button
                type="button"
                onClick={() => setStage(2)}
                data-testid="guided-reveal-options-btn"
              >
                Reveal Options & Begin Elimination
              </Button>
            </div>
          )}

          {/* STAGE 2: Socratic Elimination & Selection */}
          {stage === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  Step 2: Which option satisfies <strong>all</strong> constraints? (
                  {current.type === "single"
                    ? "Select ONE"
                    : `Select ${current.selectionCount}`}
                  )
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void requestHint()}
                  data-testid="guided-hint-btn"
                >
                  <Lightbulb className="h-4 w-4" />
                  Socratic Hint (No Answer Spoiler)
                </Button>
              </div>

              {coachHint && (
                <div
                  data-testid="guided-hint-box"
                  className="rounded-md border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-slate-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-slate-200"
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Sparkles className="h-3.5 w-3.5 text-blue-700" />
                    Coach Prompt ({coachHint.source === "ai_tutor" ? "AI Tutor" : "Offline Guided"})
                  </p>
                  <p className="mt-1 leading-5">{coachHint.guidance}</p>
                  <p className="mt-1.5 font-medium">{coachHint.followUpQuestion}</p>
                </div>
              )}

              <div className="space-y-2.5">
                {current.options.map((opt, idx) => {
                  const checked = selectedIds.includes(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 text-sm hover:border-slate-400 dark:border-slate-700"
                    >
                      <input
                        type={current.type === "single" ? "radio" : "checkbox"}
                        name="guided-choice"
                        checked={checked}
                        onChange={() => {
                          if (current.type === "single") {
                            setSelectedIds([opt.id]);
                          } else {
                            setSelectedIds((prev) =>
                              prev.includes(opt.id)
                                ? prev.filter((id) => id !== opt.id)
                                : prev.length < current.selectionCount
                                  ? [...prev, opt.id]
                                  : prev
                            );
                          }
                        }}
                        data-testid={`guided-option-${idx}`}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <span>{opt.text}</span>
                    </label>
                  );
                })}
              </div>

              <Button
                type="button"
                disabled={selectedIds.length === 0 || busy}
                onClick={() => void submitGuidedAnswer()}
                data-testid="guided-submit-btn"
              >
                Reveal Answer & Trade-Off Framework
              </Button>
            </div>
          )}

          {/* STAGE 3: Trade-off Breakdown & What-If Follow-Up */}
          {stage === 3 && result && (
            <div data-testid="guided-result-panel" className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckCircle2
                  className={
                    result.isCorrect ? "h-5 w-5 text-emerald-700" : "h-5 w-5 text-amber-600"
                  }
                />
                <span>
                  {result.isCorrect
                    ? "Strong architectural reasoning — your choice satisfies all constraints."
                    : "Review how each distractor breaks a specific requirement below."}
                </span>
              </div>

              <div className="space-y-2">
                {result.options.map((opt) => (
                  <div
                    key={opt.id}
                    className={
                      opt.isCorrect
                        ? "rounded border border-emerald-300 bg-emerald-50/70 p-3 text-sm dark:border-emerald-800 dark:bg-emerald-950/30"
                        : "rounded border border-slate-200 p-3 text-sm dark:border-slate-700"
                    }
                  >
                    <p className="font-medium">{opt.text}</p>
                    <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                      {opt.explanation}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50">
                <p className="font-semibold">Deciding Principle</p>
                <p className="mt-1">{result.decidingRule}</p>
                <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-blue-800 dark:text-blue-300">
                  <HelpCircle className="h-4 w-4" />
                  Follow-Up Variation Check
                </p>
                <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                  {result.tradeOffSummary.whatIfPrompt}
                </p>
              </div>

              <Button type="button" onClick={nextScenario}>
                Next Guided Scenario
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
