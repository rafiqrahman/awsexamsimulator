"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Edit3, ExternalLink, ShieldAlert, XCircle } from "lucide-react";
import type { DomainId } from "@/lib/exam/blueprint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface QuestionDetailData {
  id: string;
  externalKey: string | null;
  isTestFixture: boolean;
  latestVersionId: string | null;
  duplicates: Array<{
    questionId: string;
    similarity: number;
    stemPreview: string;
  }>;
  issues: Array<{
    id: string;
    category: string;
    details: string;
    status: string;
    createdAt: string;
  }>;
  versions: Array<{
    id: string;
    version: number;
    status: string;
    content: {
      examCode: "SAA-C03";
      guideRevision: string;
      domainId: DomainId;
      taskId: string;
      difficulty: "easy" | "medium" | "hard";
      type: "single" | "multiple";
      stem: string;
      selectionCount: number;
      options: Array<{ id: string; text: string; explanation: string }>;
      correctOptionIds: string[];
      winningRationale: string;
      decidingRule: string;
      allowOptionShuffle: boolean;
    };
    evidences: Array<{
      sourceTitle: string;
      url: string;
      relevantFact: string;
      verificationStatus: string;
    }>;
    quality: {
      schemaValid: boolean;
      canApprove: boolean;
      issues: Array<{ severity: string; code: string; message: string }>;
    };
    reviews: Array<{
      id: string;
      reviewerKind: string;
      reviewerProvider: string | null;
      reviewerModel: string | null;
      decision: string;
      notes: string | null;
      createdAt: string;
    }>;
    approvedAt: string | null;
    lastVerifiedAt: string | null;
    createdAt: string;
  }>;
}

export function QuestionDetailClient({
  initialDetail,
}: {
  initialDetail: QuestionDetailData;
}) {
  const [detail, setDetail] = React.useState(initialDetail);
  const [rationale, setRationale] = React.useState(
    "Verified scenario constraints, per-option rationales, and AWS documentation accuracy."
  );
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Edit-as-new-version state
  const latest = detail.versions[0]!;
  const [editing, setEditing] = React.useState(false);
  const [editStem, setEditStem] = React.useState(latest.content.stem);
  const [editRationale, setEditRationale] = React.useState(latest.content.winningRationale);
  const [editRule, setEditRule] = React.useState(latest.content.decidingRule);
  const [editNotes, setEditNotes] = React.useState("");

  async function runAction(
    endpoint: "approve" | "reject" | "quarantine",
    body: Record<string, unknown>
  ) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/questions/${detail.id}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: latest.id, ...body }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? `Action ${endpoint} failed.`);
      } else {
        setDetail(data);
        setMessage(`Version v${latest.version} updated via ${endpoint}.`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNewVersion(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/questions/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: {
            ...latest.content,
            stem: editStem,
            winningRationale: editRationale,
            decidingRule: editRule,
          },
          evidences: latest.evidences,
          notes: editNotes || "Manual revision",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to create new version.");
      } else {
        setDetail(data);
        setEditing(false);
        setEditNotes("");
        setMessage(
          `Created immutable new version v${data.versions[0].version} (requires re-approval).`
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/questions"
            className="text-xs text-blue-700 underline dark:text-blue-400"
          >
            ← Back to Question Bank
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold">
              Question {detail.externalKey ?? detail.id}
            </h1>
            <Badge
              data-testid="question-status-badge"
              variant={
                latest.status === "APPROVED"
                  ? "success"
                  : latest.status === "REJECTED" || latest.status === "QUARANTINED"
                    ? "danger"
                    : "warning"
              }
            >
              v{latest.version} • {latest.status}
            </Badge>
            <Badge variant="outline">
              {latest.content.domainId} • Task {latest.content.taskId}
            </Badge>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setEditStem(latest.content.stem);
            setEditRationale(latest.content.winningRationale);
            setEditRule(latest.content.decidingRule);
            setEditing((v) => !v);
          }}
          data-testid="toggle-edit-version-btn"
        >
          <Edit3 className="h-4 w-4" aria-hidden="true" />
          {editing ? "Cancel Edit" : "Edit as New Version"}
        </Button>
      </div>

      {message && (
        <div
          role="status"
          data-testid="question-action-success"
          className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {message}
        </div>
      )}
      {error && (
        <div
          role="alert"
          data-testid="question-action-error"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {/* Duplicate Warning */}
      {detail.duplicates.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-800">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Potential Near-Duplicates Detected
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs">
            {detail.duplicates.map((d) => (
              <p key={d.questionId}>
                Similarity <strong>{Math.round(d.similarity * 100)}%</strong> —{" "}
                <Link
                  href={`/admin/questions/${d.questionId}`}
                  className="text-blue-700 underline"
                >
                  {d.stemPreview}...
                </Link>
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Edit as New Version Form */}
      {editing && (
        <Card className="border-[#1e3a5f]">
          <CardHeader>
            <CardTitle className="text-base">
              Create Version v{latest.version + 1} (Immutable Versioning)
            </CardTitle>
            <CardDescription>
              Previous versions remain immutable for historical attempt reproducibility. New
              versions require explicit human re-approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveNewVersion} className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Scenario Stem</span>
                <textarea
                  rows={3}
                  value={editStem}
                  onChange={(e) => setEditStem(e.target.value)}
                  data-testid="edit-version-stem"
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Winning Rationale</span>
                <textarea
                  rows={2}
                  value={editRationale}
                  onChange={(e) => setEditRationale(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Deciding Rule</span>
                <textarea
                  rows={2}
                  value={editRule}
                  onChange={(e) => setEditRule(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <input
                placeholder="Revision note (why this version was created)"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <Button type="submit" disabled={busy} data-testid="save-new-version-btn">
                Save as v{latest.version + 1}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Latest Version Content & Options */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Latest Version (v{latest.version}) — Full Content & Explanations
          </CardTitle>
          <CardDescription>
            Guide Rev {latest.content.guideRevision} • Source last verified:{" "}
            {latest.lastVerifiedAt
              ? `${latest.lastVerifiedAt.slice(0, 16).replace("T", " ")} UTC`
              : "Not yet verified"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="whitespace-pre-wrap leading-6">{latest.content.stem}</p>

          <div className="space-y-2">
            {latest.content.options.map((opt) => {
              const isCorrect = latest.content.correctOptionIds.includes(opt.id);
              return (
                <div
                  key={opt.id}
                  className={
                    isCorrect
                      ? "rounded border border-emerald-300 bg-emerald-50/70 p-3 dark:border-emerald-800 dark:bg-emerald-950/30"
                      : "rounded border border-slate-200 p-3 dark:border-slate-700"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{opt.text}</span>
                    {isCorrect && <Badge variant="success">Correct</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {opt.explanation}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="rounded bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
            <p className="font-semibold">Winning Rationale</p>
            <p className="mt-1">{latest.content.winningRationale}</p>
            <p className="mt-2 font-semibold">Deciding Rule</p>
            <p className="mt-1">{latest.content.decidingRule}</p>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">
              Evidence Citations ({latest.evidences.length})
            </p>
            {latest.evidences.length === 0 ? (
              <p className="mt-1 text-xs text-red-700">
                No citations attached. At least one official AWS citation is required to approve.
              </p>
            ) : (
              <ul className="mt-1 space-y-1 text-xs">
                {latest.evidences.map((ev, i) => (
                  <li key={`${ev.url}-${i}`}>
                    <a
                      href={ev.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                    >
                      {ev.sourceTitle} <ExternalLink className="h-3 w-3" />
                    </a>{" "}
                    — {ev.relevantFact} ({ev.verificationStatus})
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Human Approval Gate */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Human Approval & Governance Gate</CardTitle>
          <CardDescription>
            Automated checks cannot bypass manual approval. Every decision is persisted in the
            review audit trail.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {latest.quality.issues.length > 0 && (
            <ul className="space-y-1 text-xs">
              {latest.quality.issues.map((iss, idx) => (
                <li
                  key={idx}
                  className={
                    iss.severity === "error" ? "text-red-700 font-medium" : "text-amber-700"
                  }
                >
                  [{iss.severity.toUpperCase()}] {iss.code}: {iss.message}
                </li>
              ))}
            </ul>
          )}

          <label className="block space-y-1 text-sm">
            <span className="text-xs font-medium">Review Rationale / Reason</span>
            <input
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              data-testid="approval-rationale-input"
              className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy || !latest.quality.canApprove || latest.status === "APPROVED"}
              onClick={() => void runAction("approve", { rationale })}
              data-testid="approve-question-btn"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Approve v{latest.version}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy || latest.status === "APPROVED" || latest.status === "REJECTED"}
              onClick={() => void runAction("reject", { reason: rationale })}
              data-testid="reject-question-btn"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Reject
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || latest.status === "QUARANTINED"}
              onClick={() => void runAction("quarantine", { reason: rationale })}
              data-testid="quarantine-question-btn"
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Quarantine
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Version & Review History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Version & Review History ({detail.versions.length} versions)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {detail.versions.map((v) => (
            <div
              key={v.id}
              className="rounded border border-slate-200 p-3 dark:border-slate-700"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  v{v.version} — {v.status}
                </span>
                <span className="text-slate-500">
                  Created {v.createdAt.slice(0, 16).replace("T", " ")} UTC
                </span>
              </div>
              {v.reviews.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                  {v.reviews.map((r) => (
                    <li key={r.id}>
                      <strong>
                        {r.reviewerKind === "ai"
                          ? `AI (${r.reviewerProvider}/${r.reviewerModel})`
                          : "Human"}
                      </strong>{" "}
                      → <strong>{r.decision}</strong>: {r.notes ?? "—"} (
                      {r.createdAt.slice(0, 16).replace("T", " ")} UTC)
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
