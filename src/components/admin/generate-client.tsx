"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Cpu, Play, RefreshCw, ShieldAlert } from "lucide-react";
import { DOMAIN_IDS, DOMAINS } from "@/lib/exam/blueprint";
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
  cancelRequested: boolean;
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
  const [enableReview, setEnableReview] = React.useState(true);
  const [autoApproveChecked, setAutoApproveChecked] = React.useState(false);
  const [liveBank, setLiveBank] = React.useState<BankSummary>(bank);
  const [jobs, setJobs] = React.useState<JobSummaryView[]>(initialJobs);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const generatorRole = roles.find((r) => r.role === "generator");
  const reviewerRole = roles.find((r) => r.role === "reviewer");
  const sameProvider =
    Boolean(generatorRole?.provider && reviewerRole?.provider) &&
    generatorRole?.provider === reviewerRole?.provider;

  async function refreshJobs() {
    if (!vaultUnlocked) return;
    const [jobsRes, dashRes] = await Promise.all([
      fetch("/api/admin/generation/jobs"),
      fetch("/api/dashboard"),
    ]);
    if (jobsRes.ok) {
      const data = await jobsRes.json();
      setJobs(data.jobs ?? []);
    }
    if (dashRes.ok) {
      const dashData = await dashRes.json();
      if (dashData.bank) setLiveBank(dashData.bank);
    }
  }

  async function handleStartBatch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/admin/generation/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count,
          domainId,
          difficulty,
          enableIndependentReview: enableReview,
          autoApproveChecked: enableReview && autoApproveChecked,
          runSync: count <= 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to start generation batch.");
      } else {
        setNotice(
          `Batch job ${data.id} (${data.status}): ${data.validCount} valid drafts created (${data.checkedCount} independently checked).` +
            (enableReview && autoApproveChecked
              ? " Items with 100% blind-reviewer agreement were auto-approved; any conflicts remain in Validation Queue."
              : " Review or bulk-approve checked items in Validation Queue.")
        );
        await refreshJobs();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Draft Batch Generation</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Generate original SAA-C03 draft questions outside exam mode, run blind independent
            review, and send drafts to the Human Validation Queue.{" "}
            <strong>No draft is ever auto-approved.</strong>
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
            Current Approved Bank Deficits for 65-Question Full Exam
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          {DOMAIN_IDS.map((d) => (
            <div
              key={d}
              className="rounded-md border border-slate-200 p-3 text-xs dark:border-slate-700"
            >
              <p className="font-semibold">
                {d} — {DOMAINS[d].shortTitle}
              </p>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                Approved: <strong>{liveBank.productionApprovedByDomain[d]}</strong> • Shortfall:{" "}
                <strong>{liveBank.productionShortfallForFullExam[d]}</strong>
              </p>
            </div>
          ))}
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

            <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium">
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
                {busy ? "Generating Drafts..." : "Generate Draft Batch"}
              </Button>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Usage audit: {initialUsage.totals.calls} calls •{" "}
                {initialUsage.totals.totalInputTokens.toLocaleString()} in /{" "}
                {initialUsage.totals.totalOutputTokens.toLocaleString()} out tokens
                {initialUsage.totals.hasUnknownPricing
                  ? " (pricing unavailable for some models — token usage only)"
                  : ` (~$${initialUsage.totals.totalEstimatedCostUsd.toFixed(4)} est.)`}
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
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Durable Generation Jobs ({jobs.length})</CardTitle>
            <CardDescription>
              Persisted in SQLite; resumable after restart and cancellable between items.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void refreshJobs()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No generation jobs run yet.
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
                    <th className="py-2 pl-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td className="py-2.5 pr-3 text-xs">
                        {j.createdAt.slice(0, 16).replace("T", " ")} UTC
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
                          {j.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {j.validCount} / {j.requestedCount}
                      </td>
                      <td className="py-2.5 px-3 text-right">{j.checkedCount}</td>
                      <td className="py-2.5 px-3 text-right">{j.failedCount}</td>
                      <td className="py-2.5 pl-3 text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/admin/jobs/${j.id}`}>Inspect</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
