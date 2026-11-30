"use client";

import * as React from "react";
import Link from "next/link";
import { Calendar, Info, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface AnalyticsData {
  targetExamDate: string | null;
  readiness: {
    status: string;
    message: string;
    fullProductionMocksCompleted: number;
  };
  noveltySplit: {
    unseenTotal: number;
    unseenCorrect: number;
    unseenPercent: number;
    repeatTotal: number;
    repeatCorrect: number;
    repeatPercent: number;
    noveltyRatio: number;
  };
  domainMastery: Array<{
    domainId: string;
    domainTitle: string;
    weightPercent: number;
    total: number;
    correct: number;
    percent: number;
    unseenTotal: number;
    unseenPercent: number;
  }>;
  weakestTasks: Array<{
    taskId: string;
    domainId: string;
    taskTitle: string;
    total: number;
    correct: number;
    accuracy: number;
  }>;
  misconceptions: Array<{
    tag: string;
    attempts: number;
    incorrect: number;
    accuracy: number;
  }>;
}

export function AnalyticsClient({ initialData }: { initialData: AnalyticsData }) {
  const [data, setData] = React.useState(initialData);
  const [dateInput, setDateInput] = React.useState(
    initialData.targetExamDate ? initialData.targetExamDate.slice(0, 10) : ""
  );
  const [savingDate, setSavingDate] = React.useState(false);

  async function saveExamDate(e: React.FormEvent) {
    e.preventDefault();
    setSavingDate(true);
    try {
      const res = await fetch("/api/analytics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetExamDate: dateInput ? `${dateInput}T00:00:00.000Z` : null,
        }),
      });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setSavingDate(false);
    }
  }

  const daysRemaining = React.useMemo(() => {
    if (!data.targetExamDate) return null;
    const diff = Date.parse(data.targetExamDate) - new Date().setHours(0, 0, 0, 0);
    return Math.ceil(diff / (24 * 60 * 60 * 1000));
  }, [data.targetExamDate]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Learning Analytics & Practice Readiness
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Track unseen-question accuracy separately from repeats, identify weak SAA-C03 tasks,
            and plan study phases without bogus AWS pass predictions.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/study/guided">Guided Reasoning</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/practice/targeted">Drill Weak Areas</Link>
          </Button>
        </div>
      </div>

      {/* Unofficial Readiness + Target Exam Date */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4" />
                Unofficial Practice Readiness
              </CardTitle>
              <Badge variant="secondary">
                {data.readiness.status.replace("_", " ").toUpperCase()}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <p>{data.readiness.message}</p>
            <p className="text-xs text-slate-500">
              Completed full 65-question production mocks:{" "}
              <strong>{data.readiness.fullProductionMocksCompleted}</strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4" />
              Target Exam Date
            </CardTitle>
            <CardDescription>
              Unset by default; configure anytime for a self-paced Phase A–D plan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveExamDate} className="space-y-2">
              <input
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                aria-label="Target exam date"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <Button type="submit" size="sm" disabled={savingDate}>
                {savingDate ? "Saving..." : "Save Target Date"}
              </Button>
            </form>
            {daysRemaining !== null && (
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                {daysRemaining > 0
                  ? `${daysRemaining} day(s) until target date.`
                  : "Target date reached or passed."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Unseen vs Repeat Split */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Unseen (First-Attempt) Accuracy</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {data.noveltySplit.unseenPercent.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 dark:text-slate-400">
            {data.noveltySplit.unseenCorrect} / {data.noveltySplit.unseenTotal} first-time
            questions answered correctly.
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Repeated Practice Accuracy</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {data.noveltySplit.repeatPercent.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 dark:text-slate-400">
            {data.noveltySplit.repeatCorrect} / {data.noveltySplit.repeatTotal} repeated
            attempts (separated so memorization does not inflate readiness).
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Novelty Ratio</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {data.noveltySplit.noveltyRatio.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-600 dark:text-slate-400">
            Share of total study attempts that were unseen questions.
          </CardContent>
        </Card>
      </div>

      {/* Domain Mastery & Weakest Tasks */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Domain Mastery</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {data.domainMastery.map((d) => (
              <div key={d.domainId} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">
                    {d.domainId} — {d.domainTitle} ({d.weightPercent}%)
                  </span>
                  <span>
                    {d.correct}/{d.total} ({d.percent.toFixed(1)}%) • Unseen:{" "}
                    {d.unseenPercent.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-[#1e3a5f] dark:bg-blue-500"
                    style={{ width: `${Math.min(100, d.percent)}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top Weakest Tasks & Misconceptions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {data.weakestTasks.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Complete Study Mode or Guided Reasoning questions to surface weakest tasks.
              </p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.weakestTasks.map((t) => (
                  <li
                    key={t.taskId}
                    className="flex items-center justify-between rounded border border-slate-200 p-2.5 dark:border-slate-700"
                  >
                    <span>
                      <strong>Task {t.taskId}:</strong> {t.taskTitle}
                    </span>
                    <Badge variant={t.accuracy < 70 ? "warning" : "success"}>
                      {t.correct}/{t.total} ({t.accuracy.toFixed(1)}%)
                    </Badge>
                  </li>
                ))}
              </ul>
            )}

            {data.misconceptions.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-semibold text-slate-500">Recurring Misconception Tags</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {data.misconceptions.map((m) => (
                    <Badge key={m.tag} variant="outline">
                      {m.tag} ({m.incorrect} missed)
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Progressive Phase A-D Study Guide */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Info className="h-4 w-4" />
            Recommended Progressive Study Strategy (Spec §23)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
            <p className="font-semibold">Phase A — Diagnose</p>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              15-question mixed sprint; review every mistake by dominant requirement.
            </p>
          </div>
          <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
            <p className="font-semibold">Phase B — Reason</p>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              Daily 10–20 question Study & Guided Reasoning sets targeting weak tasks.
            </p>
          </div>
          <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
            <p className="font-semibold">Phase C — Timed</p>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              30q/60m pacing drills, then 2+ full 65q/130m unseen-heavy simulations (~2 min/q).
            </p>
          </div>
          <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
            <p className="font-semibold">Phase D — Review</p>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              Revisit missed architectural trade-offs and official AWS docs; rest before exam day.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
