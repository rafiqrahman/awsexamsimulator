"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCheck, CheckCircle2, Sparkles } from "lucide-react";
import type { QuestionListItem } from "@/components/admin/questions-admin-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function ValidationQueueClient({
  initialItems,
  vaultUnlocked = false,
}: {
  initialItems: QuestionListItem[];
  vaultUnlocked?: boolean;
}) {
  const [items, setItems] = React.useState<QuestionListItem[]>(initialItems);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [aiFixBusy, setAiFixBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const technicallyCheckedCount = items.filter(
    (i) => i.status === "TECHNICALLY_CHECKED"
  ).length;
  const aiFixableCount = items.filter(
    (i) => i.status === "HUMAN_REVIEW" || i.status === "TECHNICALLY_CHECKED"
  ).length;

  async function handleAiFixAll() {
    setAiFixBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/questions/ai-fix-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ concurrency: 5, reasoningEffort: "medium" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "AI Fix & Re-Verify failed.");
      } else {
        const approvedSet = new Set<string>(data.approvedQuestionIds ?? []);
        setItems((prev) => prev.filter((item) => !approvedSet.has(item.questionId)));
        setNotice(
          `AI Fix & Re-Verify completed: ${data.approvedCount} question(s) revised, blind-verified, and approved into your exam bank.` +
            (data.stillNeedsReviewCount > 0
              ? ` (${data.stillNeedsReviewCount} still require manual inspection.)`
              : "")
        );
      }
    } finally {
      setAiFixBusy(false);
    }
  }

  async function handleBulkApprove() {
    setBulkBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/questions/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rationale:
            "Bulk-approved after passing Blind Independent Review agreement (AI cross-checked; not individually human-audited).",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Bulk approval failed.");
      } else {
        const approvedSet = new Set<string>(data.approvedQuestionIds ?? []);
        setItems((prev) => prev.filter((item) => !approvedSet.has(item.questionId)));
        setNotice(
          `Approved ${data.approvedCount} independently checked question(s) into your active exam bank.` +
            (data.skippedCount > 0
              ? ` (${data.skippedCount} skipped due to missing citations or validation errors.)`
              : "")
        );
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleQuickApprove(questionId: string) {
    setBusyId(questionId);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(`/api/admin/questions/${questionId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rationale: "Quick-approved from Validation Queue.",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Quick approval failed (check citations/schema).");
      } else {
        setItems((prev) => prev.filter((i) => i.questionId !== questionId));
        setNotice("Question approved into your active exam bank.");
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Validation & Approval Queue</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Items marked <strong>TECHNICALLY_CHECKED</strong> passed schema validation and blind
            independent AI review with 100% agreement. Disagreements stay in{" "}
            <strong>HUMAN_REVIEW</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {aiFixableCount > 0 && (
            <Button
              type="button"
              variant="primary"
              disabled={!vaultUnlocked || aiFixBusy || bulkBusy}
              onClick={() => void handleAiFixAll()}
              data-testid="ai-fix-review-all-btn"
              title={
                vaultUnlocked
                  ? "Use AI to apply reviewer feedback, re-run blind review, and auto-approve passing questions"
                  : "Unlock Admin Vault in AI Keys first"
              }
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {aiFixBusy
                ? "AI Fixing & Re-Verifying..."
                : `AI Fix & Re-Verify All (${aiFixableCount})`}
            </Button>
          )}
          {technicallyCheckedCount > 0 && (
            <Button
              type="button"
              disabled={bulkBusy || aiFixBusy}
              onClick={() => void handleBulkApprove()}
              data-testid="bulk-approve-checked-btn"
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              {bulkBusy
                ? "Approving..."
                : `Bulk Approve All Checked (${technicallyCheckedCount})`}
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/questions">All Questions</Link>
          </Button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          data-testid="validation-notice"
          className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pending Queue ({items.length})</CardTitle>
          <CardDescription>
            Bulk-approve AI cross-checked items in one click, or inspect individual drafts when
            models disagreed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Validation queue is empty.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((item) => (
                <div
                  key={item.questionId}
                  className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          item.status === "TECHNICALLY_CHECKED" ? "success" : "warning"
                        }
                      >
                        {item.status}
                      </Badge>
                      <Badge variant="outline">
                        {item.domainId} • Task {item.taskId}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        {item.evidenceCount} citation(s) • {item.reviewCount} review(s)
                      </span>
                    </div>
                    <p className="line-clamp-2 text-sm">{item.stem}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.evidenceCount > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busyId === item.questionId}
                        onClick={() => void handleQuickApprove(item.questionId)}
                        data-testid={`quick-approve-${item.questionId}`}
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        {busyId === item.questionId ? "Approving..." : "Quick Approve"}
                      </Button>
                    )}
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/admin/questions/${item.questionId}`}>Review & Decide</Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
