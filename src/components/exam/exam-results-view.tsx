"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Flag,
  Info,
  XCircle,
} from "lucide-react";
import type { ExamResultSummaryView, ExamReviewItemView } from "@/lib/schemas/exam";
import { formatDurationHMS, formatMinutesSeconds } from "@/lib/time/clock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ReviewFilter = "all" | "incorrect" | "unanswered" | "flagged" | "pilot";
const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExamResultsView({
  result,
  items,
}: {
  result: ExamResultSummaryView;
  items: ExamReviewItemView[];
}) {
  const [filter, setFilter] = React.useState<ReviewFilter>("all");

  const filteredItems = items.filter((item) => {
    if (filter === "incorrect") return !item.isCorrect;
    if (filter === "unanswered") return item.isUnanswered;
    if (filter === "flagged") return item.isFlagged;
    if (filter === "pilot") return item.isPilot;
    return true;
  });

  function exportJson() {
    downloadFile(
      `saa-c03-result-${result.sessionId}.json`,
      JSON.stringify({ result, items }, null, 2),
      "application/json"
    );
  }

  function exportCsv() {
    const header = [
      "position",
      "domainId",
      "taskId",
      "type",
      "isPilot",
      "isCorrect",
      "isFlagged",
      "isUnanswered",
      "selectedOptionIds",
      "correctOptionIds",
    ];
    const rows = items.map((item) => [
      item.position,
      item.domainId,
      item.taskId,
      item.type,
      item.isPilot,
      item.isCorrect,
      item.isFlagged,
      item.isUnanswered,
      `"${item.selectedOptionIds.join(";")}"`,
      `"${item.correctOptionIds.join(";")}"`,
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadFile(`saa-c03-result-${result.sessionId}.csv`, csv, "text/csv;charset=utf-8");
  }

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Exam Results & Review</h1>
            <Badge variant={result.status === "TIMED_OUT" ? "warning" : "secondary"}>
              {result.status === "TIMED_OUT" ? "Auto-Submitted (Time Expired)" : "Submitted"}
            </Badge>
            {result.useTestFixtures && (
              <Badge variant="warning">SYNTHETIC TEST FIXTURES ONLY</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {result.examCode} (Guide Rev {result.guideRevision}) •{" "}
            {result.submittedAt
              ? `${result.submittedAt.slice(0, 16).replace("T", " ")} UTC`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={exportJson}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON
          </Button>
          <Button asChild size="sm">
            <Link href="/exam/setup">New Session</Link>
          </Button>
        </div>
      </div>

      {/* Explicit Non-AWS Scaled Score Notice (Spec §1.1 & §5.3) */}
      <div
        role="note"
        data-testid="scoring-disclaimer"
        className="flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-sm text-slate-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-slate-200"
      >
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
        <div>
          <p className="font-medium">
            Official AWS passing score (720/1000) is a scaled score, NOT 72% raw.
          </p>
          <p className="mt-0.5 text-slate-700 dark:text-slate-300">
            This simulator reports your raw percentage over all {result.rawTotalAll} questions as
            the primary learning metric, plus a simulated {result.simulatedScoredTotal}-item
            scored subset. It does not calculate AWS&apos;s proprietary scaled score or guarantee
            certification results.
          </p>
        </div>
      </div>

      {/* Primary & Secondary Score Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Primary Learning Metric (All Questions)</CardDescription>
            <CardTitle
              data-testid="raw-all-score"
              className="text-3xl font-bold text-[#1e3a5f] dark:text-blue-300"
            >
              {result.rawPercentAll.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600 dark:text-slate-300">
            <strong>
              {result.rawCorrectAll} / {result.rawTotalAll}
            </strong>{" "}
            correct across all items in this session.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              Simulated Scored Subset ({result.simulatedScoredTotal} items,{" "}
              {result.pilotCount} pilot excluded)
            </CardDescription>
            <CardTitle
              data-testid="simulated-scored-score"
              className="text-3xl font-bold text-slate-900 dark:text-slate-100"
            >
              {result.simulatedScoredPercent.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600 dark:text-slate-300">
            <strong>
              {result.simulatedScoredCorrect} / {result.simulatedScoredTotal}
            </strong>{" "}
            correct on simulated scored items (unofficial).
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pacing & Completion</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {formatDurationHMS(result.timeUsedSeconds)}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
            <p>
              Avg per question:{" "}
              <strong>{formatMinutesSeconds(result.avgSecondsPerQuestion)}</strong>
            </p>
            <p>
              Unanswered: <strong>{result.unansweredCount}</strong> • Flagged:{" "}
              <strong>{result.flaggedCount}</strong>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Practice Readiness Card */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Unofficial Practice Readiness Indicator</CardTitle>
            <Badge
              variant={
                result.readinessStatus === "consistent"
                  ? "success"
                  : result.readinessStatus === "developing"
                    ? "warning"
                    : "secondary"
              }
            >
              {result.readinessStatus.replace("_", " ").toUpperCase()}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="text-sm text-slate-700 dark:text-slate-300">
          {result.readinessNotes}
        </CardContent>
      </Card>

      {/* Domain & Type Breakdown */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Domain Breakdown</CardTitle>
            <CardDescription>
              All-item accuracy and simulated scored-item accuracy per SAA-C03 domain.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Domain</th>
                    <th className="py-2 px-3 text-right">Weight</th>
                    <th className="py-2 px-3 text-right">All Items</th>
                    <th className="py-2 pl-3 text-right">Simulated Scored</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {result.domainBreakdown.map((d) => (
                    <tr key={d.domainId}>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium">
                          {d.domainId} — {d.domainTitle}
                        </span>
                        {d.sampleSizeCaution && (
                          <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">
                            (small sample)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-400">
                        {d.weightPercent}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium">
                        {d.allCorrect}/{d.allTotal} ({d.allPercent.toFixed(1)}%)
                      </td>
                      <td className="py-2.5 pl-3 text-right text-slate-700 dark:text-slate-300">
                        {d.scoredCorrect}/{d.scoredTotal} ({d.scoredPercent.toFixed(1)}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Response Type Accuracy</CardTitle>
            <CardDescription>
              Multiple-response items require exact-set match (no partial credit).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {result.typeBreakdown.map((t) => (
              <div
                key={t.type}
                className="flex items-center justify-between rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700"
              >
                <span className="font-medium capitalize">
                  {t.type === "single" ? "Multiple Choice (1)" : "Multiple Response (2+)"}
                </span>
                <span className="font-semibold">
                  {t.correct}/{t.total} ({t.percent.toFixed(1)}%)
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Question-by-Question Review with Full Explanations */}
      <section aria-labelledby="review-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="review-heading" className="text-xl font-semibold">
              Detailed Question Review & Explanations
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Every option includes why the winning architecture meets all constraints and why
              alternatives fall short.
            </p>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter reviewed items">
            {(
              [
                ["all", `All (${items.length})`],
                ["incorrect", `Incorrect (${items.filter((i) => !i.isCorrect).length})`],
                ["unanswered", `Unanswered (${items.filter((i) => i.isUnanswered).length})`],
                ["flagged", `Flagged (${items.filter((i) => i.isFlagged).length})`],
                ...(result.pilotCount > 0
                  ? ([["pilot", `Pilot (${items.filter((i) => i.isPilot).length})`]] as const)
                  : []),
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={filter === key ? "primary" : "outline"}
                onClick={() => setFilter(key as ReviewFilter)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {filteredItems.map((item) => (
            <Card key={item.sessionItemId} data-testid={`review-item-${item.position}`}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Question {item.position}</span>
                    {item.isCorrect ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Correct
                      </Badge>
                    ) : item.isUnanswered ? (
                      <Badge variant="warning" className="gap-1">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Unanswered
                      </Badge>
                    ) : (
                      <Badge variant="danger" className="gap-1">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Incorrect
                      </Badge>
                    )}
                    <Badge variant="outline">
                      {item.domainId} • Task {item.taskId}
                    </Badge>
                    <Badge variant="secondary">
                      {item.isPilot ? "Simulated Pilot (Unscored)" : "Simulated Scored"}
                    </Badge>
                    {item.isFlagged && (
                      <Badge variant="warning" className="gap-1">
                        <Flag className="h-3 w-3" aria-hidden="true" />
                        Flagged
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs text-slate-500">v{item.version}</span>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <p className="whitespace-pre-wrap text-sm leading-6 text-slate-900 dark:text-slate-100">
                  {item.stem}
                </p>

                {/* Options with per-option rationale */}
                <div className="space-y-2.5">
                  {item.options.map((opt, idx) => {
                    const letter = OPTION_LETTERS[idx] ?? String(idx + 1);
                    return (
                      <div
                        key={opt.id}
                        className={cn(
                          "rounded-md border p-3.5 text-sm",
                          opt.isCorrect
                            ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
                            : opt.isSelected
                              ? "border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30"
                              : "border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {letter}. {opt.text}
                          </p>
                          <div className="flex items-center gap-1.5">
                            {opt.isCorrect && <Badge variant="success">Correct Answer</Badge>}
                            {opt.isSelected && (
                              <Badge variant={opt.isCorrect ? "default" : "danger"}>
                                Your Choice
                              </Badge>
                            )}
                          </div>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-700 dark:text-slate-300">
                          {opt.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Winning Rationale & Deciding Rule */}
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/50">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Why the Best Answer Wins
                  </p>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    {item.winningRationale}
                  </p>
                  <p className="mt-3 font-semibold text-slate-900 dark:text-slate-100">
                    Deciding Rule
                  </p>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{item.decidingRule}</p>

                  {item.evidence.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-slate-700">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Reference Sources
                      </p>
                      <ul className="mt-1 space-y-1">
                        {item.evidence.map((ev, eIdx) => (
                          <li key={`${ev.url}-${eIdx}`} className="text-xs">
                            <a
                              href={ev.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 underline hover:text-blue-900 dark:text-blue-400"
                            >
                              {ev.sourceTitle}
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>{" "}
                            <span className="text-slate-600 dark:text-slate-400">
                              — {ev.relevantFact} ({ev.verificationStatus})
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
