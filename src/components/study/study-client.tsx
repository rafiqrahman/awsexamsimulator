"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Compass, ExternalLink, RefreshCw, XCircle } from "lucide-react";
import { DOMAIN_IDS, DOMAINS } from "@/lib/exam/blueprint";
import type { StudyQuestionItemView } from "@/server/study/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

interface AttemptFeedback {
  isCorrect: boolean;
  isFirstAttempt: boolean;
  correctOptionIds: string[];
  selectedOptionIds: string[];
  winningRationale: string;
  decidingRule: string;
  tradeOffSummary: {
    dominantDomain: string;
    keyRequirements: string[];
    misconceptionTags: string[];
    whatIfPrompt: string;
  };
  options: Array<{
    id: string;
    text: string;
    explanation: string;
    isCorrect: boolean;
    isSelected: boolean;
  }>;
  evidence: Array<{
    sourceTitle: string;
    url: string;
    relevantFact: string;
    verificationStatus: string;
  }>;
}

export function StudyClient({
  initialItems,
  initialUsingDemo,
  defaultFilter = "all",
  title = "On-the-Spot Study Mode",
  subtitle = "Practice with instant explanations showing why the best architecture wins and why every other option fails.",
}: {
  initialItems: StudyQuestionItemView[];
  initialUsingDemo: boolean;
  defaultFilter?: "all" | "unseen" | "missed";
  title?: string;
  subtitle?: string;
}) {
  const [domainId, setDomainId] = React.useState<"ALL" | "D1" | "D2" | "D3" | "D4">("ALL");
  const [filter, setFilter] = React.useState<"all" | "unseen" | "missed">(defaultFilter);
  const [items, setItems] = React.useState<StudyQuestionItemView[]>(initialItems);
  const [usingDemo, setUsingDemo] = React.useState(initialUsingDemo);
  const [index, setIndex] = React.useState(0);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [confidence, setConfidence] = React.useState<1 | 2 | 3>(2);
  const [feedback, setFeedback] = React.useState<AttemptFeedback | null>(null);
  const [loading, setLoading] = React.useState(false);

  const current = items[index];

  async function loadSet(nextDomain = domainId, nextFilter = filter) {
    setLoading(true);
    setSelectedIds([]);
    setFeedback(null);
    try {
      const res = await fetch("/api/study/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domainId: nextDomain,
          filter: nextFilter,
          count: 15,
          allowDemoDraftsFallback: true,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        setUsingDemo(Boolean(data.usingDemoDrafts));
        setIndex(0);
        setSelectedIds([]);
        setFeedback(null);
      }
    } finally {
      setLoading(false);
    }
  }

  function toggleOption(optId: string) {
    if (!current || feedback) return;
    if (current.type === "single") {
      setSelectedIds([optId]);
    } else {
      setSelectedIds((prev) => {
        if (prev.includes(optId)) return prev.filter((id) => id !== optId);
        if (prev.length >= current.selectionCount) return prev;
        return [...prev, optId];
      });
    }
  }

  async function handleCheckAnswer() {
    if (!current || selectedIds.length === 0) return;
    setLoading(true);
    try {
      const res = await fetch("/api/study/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionVersionId: current.questionVersionId,
          selectedOptionIds: selectedIds,
          confidence,
          timeSpentSeconds: 30,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as AttemptFeedback;
        setFeedback(data);
      }
    } finally {
      setLoading(false);
    }
  }

  function goToNext() {
    setSelectedIds([]);
    setFeedback(null);
    setIndex((prev) => (prev + 1 < items.length ? prev + 1 : 0));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <Badge variant="outline">Custom Practice — Not Full Exam Simulation</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/study/guided">
            <Compass className="h-4 w-4" aria-hidden="true" />
            Switch to Guided Reasoning
          </Link>
        </Button>
      </div>

      {usingDemo && (
        <div
          role="note"
          data-testid="study-demo-banner"
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Showing clearly labeled <strong>demo draft examples</strong> because 0 approved
          production questions exist yet. Approve questions in{" "}
          <Link href="/admin/validation" className="underline font-medium">
            Validation Queue
          </Link>{" "}
          to study your verified bank.
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Study domain"
          value={domainId}
          onChange={(e) => {
            const val = e.target.value as "ALL" | "D1" | "D2" | "D3" | "D4";
            setDomainId(val);
            void loadSet(val, filter);
          }}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="ALL">All Domains</option>
          {DOMAIN_IDS.map((d) => (
            <option key={d} value={d}>
              {d} — {DOMAINS[d].shortTitle}
            </option>
          ))}
        </select>

        <select
          aria-label="Study focus"
          value={filter}
          onChange={(e) => {
            const val = e.target.value as "all" | "unseen" | "missed";
            setFilter(val);
            void loadSet(domainId, val);
          }}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="all">All Eligible (Unseen First)</option>
          <option value="unseen">Unseen Only</option>
          <option value="missed">Missed / Review Errors</option>
        </select>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => void loadSet()}
        >
          <RefreshCw className="h-4 w-4" />
          Reload Set
        </Button>
      </div>

      {!current ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-slate-600 dark:text-slate-400">
            No study questions match this filter yet. Try switching filter to &quot;All Eligible&quot;.
          </CardContent>
        </Card>
      ) : (
        <Card data-testid="study-question-card">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  Item {index + 1} of {items.length}
                </Badge>
                <Badge variant="outline">
                  {current.domainId} • Task {current.taskId}
                </Badge>
                <Badge variant="secondary">
                  {current.type === "single"
                    ? "Select ONE"
                    : `Select ${current.selectionCount}`}
                </Badge>
                <Badge variant={current.previouslySeen ? "outline" : "success"}>
                  {current.previouslySeen ? "Seen Before" : "Unseen"}
                </Badge>
              </div>
              <span className="text-xs text-slate-500 capitalize">{current.difficulty}</span>
            </div>
            <CardDescription>{current.taskTitle}</CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <p className="whitespace-pre-wrap text-base leading-7 text-slate-900 dark:text-slate-100">
              {current.stem}
            </p>

            {/* Options */}
            <div className="space-y-2.5">
              {(feedback ? feedback.options : current.options).map((opt, idx) => {
                const isSelected = selectedIds.includes(opt.id);
                const revealed = feedback
                  ? feedback.options.find((o) => o.id === opt.id)
                  : null;
                return (
                  <div
                    key={opt.id}
                    className={cn(
                      "rounded-lg border p-3.5 transition-colors",
                      revealed
                        ? revealed.isCorrect
                          ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
                          : revealed.isSelected
                            ? "border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30"
                            : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60"
                        : isSelected
                          ? "border-[#1e3a5f] bg-[#e0eaf5]/50 dark:border-blue-500 dark:bg-blue-950/30"
                          : "border-slate-200 hover:border-slate-400 dark:border-slate-700"
                    )}
                  >
                    <label className="flex cursor-pointer items-start gap-3 text-sm">
                      <input
                        type={current.type === "single" ? "radio" : "checkbox"}
                        name={`study-${current.questionVersionId}`}
                        checked={isSelected}
                        disabled={Boolean(feedback)}
                        onChange={() => toggleOption(opt.id)}
                        data-testid={`study-option-${idx}`}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <span className="flex-1 leading-6">
                        <strong className="mr-1.5">{LETTERS[idx] ?? idx + 1}.</strong>
                        {opt.text}
                      </span>
                      {revealed?.isCorrect && <Badge variant="success">Correct</Badge>}
                      {revealed?.isSelected && !revealed.isCorrect && (
                        <Badge variant="danger">Your Choice</Badge>
                      )}
                    </label>
                    {revealed && (
                      <p
                        data-testid={`study-explanation-${idx}`}
                        className="mt-2 pl-7 text-xs leading-5 text-slate-700 dark:text-slate-300"
                      >
                        {revealed.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {!feedback ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Confidence:</span>
                  {([1, 2, 3] as const).map((lvl) => (
                    <Button
                      key={lvl}
                      type="button"
                      size="sm"
                      variant={confidence === lvl ? "secondary" : "outline"}
                      onClick={() => setConfidence(lvl)}
                    >
                      {lvl === 1 ? "Low" : lvl === 2 ? "Medium" : "High"}
                    </Button>
                  ))}
                </div>
                <Button
                  type="button"
                  disabled={selectedIds.length === 0 || loading}
                  onClick={() => void handleCheckAnswer()}
                  data-testid="study-check-btn"
                >
                  Check Answer & Reveal Why
                </Button>
              </div>
            ) : (
              <div
                data-testid="study-feedback-panel"
                className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50"
              >
                <div className="flex items-center gap-2 font-semibold">
                  {feedback.isCorrect ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                      <span className="text-emerald-800 dark:text-emerald-300">
                        Correct! ({feedback.isFirstAttempt ? "Unseen first attempt" : "Repeat practice"})
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-red-700" />
                      <span className="text-red-800 dark:text-red-300">
                        Not quite — review why the winning option meets every constraint.
                      </span>
                    </>
                  )}
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">
                    Why the Best Answer Wins
                  </p>
                  <p className="mt-1 text-slate-800 dark:text-slate-200">
                    {feedback.winningRationale}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Deciding Rule</p>
                  <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                    {feedback.decidingRule}
                  </p>
                </div>

                <p className="text-xs italic text-slate-600 dark:text-slate-300">
                  {feedback.tradeOffSummary.whatIfPrompt}
                </p>

                {feedback.evidence.length > 0 && (
                  <div className="border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
                    <p className="font-semibold text-slate-500">AWS Source References</p>
                    <ul className="mt-1 space-y-1">
                      {feedback.evidence.map((ev, i) => (
                        <li key={i}>
                          <a
                            href={ev.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                          >
                            {ev.sourceTitle} <ExternalLink className="h-3 w-3" />
                          </a>{" "}
                          — {ev.relevantFact}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <Button type="button" onClick={goToNext} data-testid="study-next-btn">
                    Next Question
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
