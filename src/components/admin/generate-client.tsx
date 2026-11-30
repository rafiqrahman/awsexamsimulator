"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Cpu, Play, RefreshCw, ShieldAlert, Sparkles, Square, Trash2 } from "lucide-react";
import { DOMAIN_IDS, DOMAINS, FULL_EXAM_QUOTAS } from "@/lib/exam/blueprint";
import type { BankSummary } from "@/server/exam/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface JobSummaryView {
  id: string;
  status: string;
  requestedCount: number;
  generatedCount: number;
  validCount: number;
  checkedCount: number;
  failedCount: number;
  pendingCount?: number;
  cancelRequested: boolean;
  errorMessage?: string | null;
  createdAt: string;
  finishedAt: string | null;
}

interface UsageView {
  totals: {
    calls: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEstimatedCostUsd: number;
    hasUnknownPricing: boolean;
    pricingNote: string;
  };
}

export function GenerateQuestionsClient({
  vaultUnlocked,
  bank,
  roles,
  initialJobs,
  initialUsage,
}: {
  vaultUnlocked: boolean;
  bank: BankSummary;
  roles: Array<{ role: string; provider: string | null; modelId: string | null }>;
  initialJobs: JobSummaryView[];
  initialUsage: UsageView;
}) {
  const [count, setCount] = React.useState(5);
  const [domainId, setDomainId] = React.useState<"ALL" | "D1" | "D2" | "D3" | "D4">("ALL");
  const [difficulty, setDifficulty] = React.useState<"mixed" | "easy" | "medium" | "hard">(
    "mixed"
  );
  const [concurrency, setConcurrency] = React.useState(5);
  const [reasoningEffort, setReasoningEffort] = React.useState<"low" | "medium" | "high">("medium");
  const [enableReview, setEnableReview] = React.useState(true);
  const [autoApproveChecked, setAutoApproveChecked] = React.useState(true);
  const [liveBank, setLiveBank] = React.useState<BankSummary>(bank);
  const [liveUsage, setLiveUsage] = React.useState<UsageView>(initialUsage);
  const [jobs, setJobs] = React.useState<JobSummaryView[]>(initialJobs);
  const [trackedJobId, setTrackedJobId] = React.useState<string | null>(null);
  const [trackedAutoApprove, setTrackedAutoApprove] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [queueBusy, setQueueBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const generatorRole = roles.find((r) => r.role === "generator");
  const reviewerRole = roles.find((r) => r.role === "reviewer");
  const sameProvider =
    Boolean(generatorRole?.provider && reviewerRole?.provider) &&
    generatorRole?.provider === reviewerRole?.provider;

  const hasActiveJobs = jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING");

  const refreshJobs = React.useCallback(
    async (override?: { trackedId?: string | null; trackedAuto?: boolean }) => {
      if (!vaultUnlocked) return;
      const activeTrackedId = override?.trackedId !== undefined ? override.trackedId : trackedJobId;
      const activeTrackedAuto =
        override?.trackedAuto !== undefined ? override.trackedAuto : trackedAutoApprove;

      const [jobsRes, dashRes, usageRes] = await Promise.all([
        fetch("/api/admin/generation/jobs", { cache: "no-store" }),
        fetch("/api/dashboard", { cache: "no-store" }),
        fetch("/api/admin/usage", { cache: "no-store" }),
      ]);
      if (jobsRes.ok) {
        const data = await jobsRes.json();
        const nextJobs: JobSummaryView[] = data.jobs ?? [];
        setJobs(nextJobs);

        if (activeTrackedId) {
          const tracked = nextJobs.find((j) => j.id === activeTrackedId);
          if (tracked) {
            if (tracked.status === "QUEUED" || tracked.status === "RUNNING") {
              setNotice(
                `Batch job ${tracked.id} (${tracked.status}): ${tracked.validCount} / ${tracked.requestedCount} valid drafts created (${tracked.checkedCount} independently checked)...`
              );
            } else {
              setNotice(
                `Batch job ${tracked.id} (${tracked.status}): ${tracked.validCount} valid drafts created (${tracked.checkedCount} independently checked).` +
                  (activeTrackedAuto
                    ? " Items with 100% blind-reviewer agreement were auto-approved; any conflicts remain in Validation Queue."
                    : " Review or bulk-approve checked items in Validation Queue.")
              );
              setTrackedJobId(null);
            }
          }
        }
      }
      if (dashRes.ok) {
        const dashData = await dashRes.json();
        if (dashData.bank) setLiveBank(dashData.bank);
      }
      if (usageRes.ok) {
        const usageData = await usageRes.json();
        if (usageData.totals) setLiveUsage(usageData);
      }
    },
    [vaultUnlocked, trackedJobId, trackedAutoApprove]
  );

  React.useEffect(() => {
    if (!vaultUnlocked || (!hasActiveJobs && !trackedJobId)) return;
    const timer = window.setInterval(() => {
      void refreshJobs();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [vaultUnlocked, hasActiveJobs, trackedJobId, refreshJobs]);

  async function handleStartBatch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const effectiveAutoApprove = enableReview && autoApproveChecked;

    try {
      const res = await fetch("/api/admin/generation/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count,
          domainId,
          difficulty,
          concurrency,
          reasoningEffort,
          enableIndependentReview: enableReview,
          autoApproveChecked: effectiveAutoApprove,
          autoReviseOnFeedback: enableReview,
          runSync: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to start generation batch.");
      } else {
        setTrackedJobId(data.id);
        setTrackedAutoApprove(effectiveAutoApprove);
        setNotice(
          `Batch job ${data.id} (${data.status}): ${data.validCount} / ${data.requestedCount} valid drafts created (${data.checkedCount} independently checked). Updating live...`
        );
        await refreshJobs({ trackedId: data.id, trackedAuto: effectiveAutoApprove });
      }
    } finally {
      setBusy(false);
    }
  }

  function shortfallForExams(examCount: number): number {
    return DOMAIN_IDS.reduce((sum, d) => {
      const needed = FULL_EXAM_QUOTAS[d].total * examCount;
      const have = liveBank.productionApprovedByDomain[d];
      return sum + Math.max(0, needed - have);
    }, 0);
  }

  async function handleStartExamPack(targetExamCount: 1 | 5 | 10) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/generation/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domainId: "SHORTFALL",
          targetExamCount,
          count: Math.min(700, Math.max(1, shortfallForExams(targetExamCount))),
          difficulty: "mixed",
          concurrency,
          reasoningEffort,
          enableIndependentReview: true,
          autoApproveChecked: true,
          autoReviseOnFeedback: true,
          runSync: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to start exam bank build.");
      } else {
        setTrackedJobId(data.id);
        setTrackedAutoApprove(true);
        setNotice(
          `Started ${targetExamCount}-Exam Bank Builder (${data.requestedCount} questions across missing domain quotas, ${concurrency} parallel workers, ${reasoningEffort} thinking, auto-revise & auto-approve ON). Updating live...`
        );
        await refreshJobs({ trackedId: data.id, trackedAuto: true });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelJob(jobId: string) {
    setQueueBusy(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/generation/jobs/${jobId}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to cancel job.");
      } else {
        setNotice(`Job ${jobId} marked ${data.status}.`);
        await refreshJobs();
      }
    } finally {
      setQueueBusy(null);
    }
  }

  async function handleResumeJob(jobId: string) {
    setQueueBusy(jobId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/generation/jobs/${jobId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runSync: false }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to resume job.");
      } else {
        setTrackedJobId(jobId);
        setNotice(`Resumed job ${jobId}. Updating live...`);
        await refreshJobs();
      }
    } finally {
      setQueueBusy(null);
    }
  }

  async function handleClearQueue() {
    setQueueBusy("clear");
    setError(null);
    try {
      const res = await fetch("/api/admin/generation/jobs", {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to clear job queue.");
      } else {
        setTrackedJobId(null);
        setJobs([]);
        setNotice(
          `Cleared ${data.deletedCount ?? 0} job(s) from the queue. Previously generated questions remain in your Question Bank.`
        );
        await refreshJobs();
      }
    } finally {
      setQueueBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Draft Batch Generation</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Generate original SAA-C03 draft questions outside exam mode and run blind independent
            review.{" "}
            <strong>
              By default, drafts passing 100% blind-reviewer agreement auto-approve; any
              disagreement always goes to the Human Validation Queue.
            </strong>
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/providers">Provider & Model Settings</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/validation">Validation Queue</Link>
          </Button>
        </div>
      </div>

      {!vaultUnlocked && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Admin credential vault is locked. Unlock it in Provider Settings to run AI generation.
          </span>
          <Button asChild size="sm">
            <Link href="/settings/providers">Unlock Vault</Link>
          </Button>
        </div>
      )}

      {/* Per-domain Deficit Overview */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Current Approved Bank ({liveBank.productionApprovedTotal} total) — Full Exam Quotas
          </CardTitle>
          <CardDescription>
            1 Full Exam = 65 questions (D1: 19, D2: 17, D3: 16, D4: 13). 10 Unique Full Exams =
            650 questions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {DOMAIN_IDS.map((d) => (
              <div
                key={d}
                className="rounded-md border border-slate-200 p-3 text-xs dark:border-slate-700"
              >
                <p className="font-semibold">
                  {d} — {DOMAINS[d].shortTitle}
                </p>
                <p className="mt-1 text-slate-600 dark:text-slate-400">
                  Approved: <strong>{liveBank.productionApprovedByDomain[d]}</strong> • 1-Exam
                  Shortfall: <strong>{liveBank.productionShortfallForFullExam[d]}</strong>
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900 dark:bg-blue-950/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  One-Click Exam Bank Builder (Auto-Revise + Blind Review + Auto-Approve)
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Fills exact missing domain quotas in parallel with Medium thinking and 1-pass
                  reviewer-guided auto-revision. You can start sitting for Mock Exams as soon as
                  the first 65 questions finish!
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {([1, 5, 10] as const).map((examTarget) => {
                  const needed = shortfallForExams(examTarget);
                  return (
                    <Button
                      key={examTarget}
                      type="button"
                      size="sm"
                      variant={examTarget === 10 ? "primary" : "outline"}
                      disabled={!vaultUnlocked || busy || needed === 0}
                      data-testid={`build-exams-${examTarget}-btn`}
                      onClick={() => void handleStartExamPack(examTarget)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {needed === 0
                        ? `${examTarget} Exam${examTarget > 1 ? "s" : ""} Ready ✓`
                        : `Build ${examTarget} Exam${examTarget > 1 ? "s" : ""} (+${needed}q)`}
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Batch Configuration Form */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cpu className="h-4 w-4" />
            Configure Draft Batch
          </CardTitle>
          <CardDescription>
            Generator:{" "}
            <strong>
              {generatorRole?.modelId
                ? `${generatorRole.provider} / ${generatorRole.modelId}`
                : "Not assigned"}
            </strong>{" "}
            • Reviewer:{" "}
            <strong>
              {reviewerRole?.modelId
                ? `${reviewerRole.provider} / ${reviewerRole.modelId}`
                : "Manual review only"}
            </strong>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sameProvider && enableReview && (
            <div className="mb-4 flex items-center gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Generator and Reviewer currently share the same provider ({generatorRole?.provider}).
              Cross-provider review (e.g., OpenAI + Gemini) reduces correlated errors.
            </div>
          )}

          <form onSubmit={handleStartBatch} className="grid gap-4 sm:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium">Batch Size</span>
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                data-testid="gen-count-select"
                className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={1}>1 item (quick test)</option>
                <option value={5}>5 items (default)</option>
                <option value={10}>10 items</option>
                <option value={25}>25 items</option>
                <option value={50}>50 items</option>
                <option value={65}>65 items (1 Full Exam)</option>
                <option value={130}>130 items (2 Full Exams)</option>
                <option value={325}>325 items (5 Full Exams)</option>
                <option value={650}>650 items (10 Full Exams)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium">Target Domain</span>
              <select
                value={domainId}
                onChange={(e) =>
                  setDomainId(e.target.value as "ALL" | "D1" | "D2" | "D3" | "D4")
                }
                className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="ALL">Balanced Across All Domains</option>
                {DOMAIN_IDS.map((d) => (
                  <option key={d} value={d}>
                    {d} — {DOMAINS[d].shortTitle}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium">Difficulty Mix</span>
              <select
                value={difficulty}
                onChange={(e) =>
                  setDifficulty(e.target.value as "mixed" | "easy" | "medium" | "hard")
                }
                className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="mixed">Mixed (Easy/Med/Hard)</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium">Parallel Workers</span>
              <select
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                data-testid="gen-concurrency-select"
                className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={1}>1 (serial)</option>
                <option value={3}>3 parallel</option>
                <option value={5}>5 parallel (fastest)</option>
                <option value={8}>8 parallel (turbo)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="font-medium">Author Thinking Speed</span>
              <select
                value={reasoningEffort}
                onChange={(e) =>
                  setReasoningEffort(e.target.value as "low" | "medium" | "high")
                }
                data-testid="gen-reasoning-select"
                className="w-full rounded border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="low">Fast (Low thinking — quickest)</option>
                <option value="medium">Balanced (Medium thinking — recommended for accuracy)</option>
                <option value="high">Deep (High thinking — slowest)</option>
              </select>
            </label>

            <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium sm:col-span-2">
              <input
                type="checkbox"
                checked={enableReview}
                onChange={(e) => {
                  setEnableReview(e.target.checked);
                  if (!e.target.checked) setAutoApproveChecked(false);
                }}
              />
              Run Blind Independent Review
            </label>

            <div className="sm:col-span-4 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
              <label className="flex items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  disabled={!enableReview}
                  checked={enableReview && autoApproveChecked}
                  onChange={(e) => setAutoApproveChecked(e.target.checked)}
                  data-testid="auto-approve-checked-toggle"
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    Auto-approve drafts that pass Blind Independent Review (100% agreement +
                    valid citations)
                  </strong>
                  <span className="block text-slate-600 dark:text-slate-400">
                    Best used with cross-provider models (e.g., Gemini Neon authoring + OpenAI
                    blind-reviewing). Any item where models disagree still stays in Validation
                    Queue for manual inspection.
                  </span>
                </span>
              </label>
            </div>

            <div className="sm:col-span-4 flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={!vaultUnlocked || busy}
                data-testid="generate-batch-btn"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {busy ? "Starting Batch..." : "Generate Draft Batch"}
              </Button>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Usage audit: {liveUsage.totals.calls} calls •{" "}
                {liveUsage.totals.totalInputTokens.toLocaleString()} in /{" "}
                {liveUsage.totals.totalOutputTokens.toLocaleString()} out tokens
                {liveUsage.totals.hasUnknownPricing
                  ? " (pricing unavailable for some models — token usage only)"
                  : ` (~$${liveUsage.totals.totalEstimatedCostUsd.toFixed(4)} est.)`}
              </span>
            </div>
          </form>

          {notice && (
            <p
              role="status"
              data-testid="gen-job-notice"
              className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400"
            >
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Durable Jobs Table */}
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">
              Durable Generation Jobs ({jobs.length})
              {hasActiveJobs && (
                <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">
                  • auto-refreshing
                </span>
              )}
            </CardTitle>
            <CardDescription>
              Persisted in SQLite; resumable after restart and cancellable between items. Clearing
              the queue preserves all already-generated questions.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!vaultUnlocked || queueBusy !== null}
              onClick={() => void refreshJobs()}
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="clear-jobs-queue-btn"
              disabled={!vaultUnlocked || jobs.length === 0 || queueBusy !== null}
              onClick={() => void handleClearQueue()}
            >
              <Trash2 className="h-4 w-4" />
              {queueBusy === "clear" ? "Clearing..." : "Clear Queue"}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No generation jobs in queue.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-700">
                  <tr>
                    <th className="py-2 pr-3">Created</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Valid / Requested</th>
                    <th className="py-2 px-3 text-right">Independently Checked</th>
                    <th className="py-2 px-3 text-right">Failed</th>
                    <th className="py-2 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {jobs.map((j) => {
                    const canResume =
                      vaultUnlocked &&
                      (j.status === "PAUSED" ||
                        j.status === "QUEUED" ||
                        ((j.status === "PARTIAL" || j.status === "FAILED") &&
                          (j.pendingCount ?? 0) > 0));
                    const canCancel =
                      vaultUnlocked &&
                      (j.status === "QUEUED" || j.status === "RUNNING" || j.status === "PAUSED");

                    return (
                      <tr key={j.id}>
                        <td className="py-2.5 pr-3 text-xs">
                          <div>{j.createdAt.slice(0, 16).replace("T", " ")} UTC</div>
                          {j.errorMessage && (
                            <p className="mt-0.5 max-w-xs text-[11px] text-amber-700 dark:text-amber-400">
                              {j.errorMessage}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={
                              j.status === "COMPLETED"
                                ? "success"
                                : j.status === "FAILED" || j.status === "CANCELLED"
                                  ? "danger"
                                  : "warning"
                            }
                          >
                            {j.cancelRequested && j.status === "RUNNING"
                              ? "CANCELLING"
                              : j.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {j.validCount} / {j.requestedCount}
                        </td>
                        <td className="py-2.5 px-3 text-right">{j.checkedCount}</td>
                        <td className="py-2.5 px-3 text-right">{j.failedCount}</td>
                        <td className="py-2.5 pl-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {canResume && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={queueBusy !== null}
                                onClick={() => void handleResumeJob(j.id)}
                              >
                                <Play className="h-3.5 w-3.5" />
                                Resume
                              </Button>
                            )}
                            {canCancel && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={queueBusy !== null}
                                onClick={() => void handleCancelJob(j.id)}
                              >
                                <Square className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            )}
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/admin/jobs/${j.id}`}>Inspect</Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
