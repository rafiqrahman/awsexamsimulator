"use client";

import * as React from "react";
import Link from "next/link";
import { Download, FileUp, Plus, Search } from "lucide-react";
import { DOMAIN_IDS, DOMAIN_TASKS, DOMAINS, type DomainId } from "@/lib/exam/blueprint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface QuestionListItem {
  questionId: string;
  externalKey: string | null;
  versionCount: number;
  latestVersionId: string;
  version: number;
  domainId: DomainId;
  taskId: string;
  difficulty: string;
  type: string;
  stem: string;
  status: string;
  guideRevision: string;
  evidenceCount: number;
  openIssueCount: number;
  reviewCount: number;
  lastVerifiedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  authoredBy: { kind: string; provider?: string; model?: string };
}

function statusVariant(status: string) {
  if (status === "APPROVED") return "success" as const;
  if (status === "REJECTED" || status === "QUARANTINED") return "danger" as const;
  if (status === "HUMAN_REVIEW" || status === "TECHNICALLY_CHECKED") return "warning" as const;
  return "secondary" as const;
}

export function QuestionsAdminClient({
  initialItems,
  initialTotal,
  defaultStatusFilter = "ALL",
}: {
  initialItems: QuestionListItem[];
  initialTotal: number;
  defaultStatusFilter?: string;
}) {
  const [items, setItems] = React.useState<QuestionListItem[]>(initialItems);
  const [total, setTotal] = React.useState(initialTotal);
  const [statusFilter, setStatusFilter] = React.useState(defaultStatusFilter);
  const [domainFilter, setDomainFilter] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  // New question dialog state
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newDomain, setNewDomain] = React.useState<DomainId>("D1");
  const [newTask, setNewTask] = React.useState("1.1");
  const [newDifficulty, setNewDifficulty] = React.useState<"easy" | "medium" | "hard">("medium");
  const [newType, setNewType] = React.useState<"single" | "multiple">("single");
  const [newStem, setNewStem] = React.useState("");
  const [newOptions, setNewOptions] = React.useState([
    { id: "opt-1", text: "", explanation: "", isCorrect: true },
    { id: "opt-2", text: "", explanation: "", isCorrect: false },
    { id: "opt-3", text: "", explanation: "", isCorrect: false },
    { id: "opt-4", text: "", explanation: "", isCorrect: false },
  ]);
  const [newWinningRationale, setNewWinningRationale] = React.useState("");
  const [newDecidingRule, setNewDecidingRule] = React.useState("");
  const [newSourceTitle, setNewSourceTitle] = React.useState("");
  const [newSourceUrl, setNewSourceUrl] = React.useState(DOMAINS.D1.sourceUrl);
  const [newSourceFact, setNewSourceFact] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  // Import JSON dialog state
  const [importOpen, setImportOpen] = React.useState(false);
  const [importJsonText, setImportJsonText] = React.useState("");
  const [importPreview, setImportPreview] = React.useState<{
    totalProvided: number;
    validCount: number;
    duplicateCount: number;
    errorCount: number;
    importedCount: number;
    committed: boolean;
    errors: Array<{ index: number; message: string }>;
    note: string;
  } | null>(null);
  const [importError, setImportError] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

  const tasksForDomain = DOMAIN_TASKS.filter((t) => t.domainId === newDomain);

  const fetchFiltered = React.useCallback(
    async (opts?: { status?: string; domain?: string; q?: string }) => {
      setLoading(true);
      try {
        const s = opts?.status ?? statusFilter;
        const d = opts?.domain ?? domainFilter;
        const q = opts?.q ?? search;
        const params = new URLSearchParams();
        if (s !== "ALL") params.set("status", s);
        if (d !== "ALL") params.set("domainId", d);
        if (q.trim()) params.set("search", q.trim());
        params.set("limit", "100");
        const res = await fetch(`/api/admin/questions?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setItems(data.items ?? []);
          setTotal(data.total ?? 0);
        }
      } finally {
        setLoading(false);
      }
    },
    [domainFilter, search, statusFilter]
  );

  function handleTypeChange(nextType: "single" | "multiple") {
    setNewType(nextType);
    if (nextType === "multiple" && newOptions.length < 5) {
      setNewOptions((prev) => [
        ...prev.map((o, idx) => ({ ...o, isCorrect: idx < 2 })),
        { id: "opt-5", text: "", explanation: "", isCorrect: false },
      ]);
    } else if (nextType === "single") {
      setNewOptions((prev) =>
        prev.slice(0, 4).map((o, idx) => ({ ...o, isCorrect: idx === 0 }))
      );
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      const correctOptionIds = newOptions.filter((o) => o.isCorrect).map((o) => o.id);
      const evidences =
        newSourceTitle.trim() && newSourceUrl.trim() && newSourceFact.trim()
          ? [
              {
                sourceTitle: newSourceTitle.trim(),
                url: newSourceUrl.trim(),
                relevantFact: newSourceFact.trim(),
                verificationStatus: "unverified" as const,
              },
            ]
          : [];

      const res = await fetch("/api/admin/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: {
            examCode: "SAA-C03",
            guideRevision: "1.1",
            domainId: newDomain,
            taskId: newTask,
            difficulty: newDifficulty,
            type: newType,
            stem: newStem,
            selectionCount: correctOptionIds.length,
            options: newOptions.map((o) => ({
              id: o.id,
              text: o.text,
              explanation: o.explanation,
            })),
            correctOptionIds,
            winningRationale: newWinningRationale,
            decidingRule: newDecidingRule,
          },
          evidences,
          authoredBy: { kind: "human" },
        }),
      });

      const body = await res.json();
      if (!res.ok) {
        setCreateError(
          body?.error?.message ??
            "Validation failed. Check all fields and option counts."
        );
        setCreating(false);
        return;
      }

      setCreateOpen(false);
      setNewStem("");
      setNewWinningRationale("");
      setNewDecidingRule("");
      setNewSourceTitle("");
      setNewSourceFact("");
      await fetchFiltered();
    } catch {
      setCreateError("Failed to create draft question.");
    } finally {
      setCreating(false);
    }
  }

  async function handleImport(commit: boolean) {
    setImporting(true);
    setImportError(null);
    try {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(importJsonText);
      } catch {
        setImportError("Invalid JSON syntax. Please verify your import payload.");
        setImporting(false);
        return;
      }

      const res = await fetch("/api/admin/questions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commit, payload: parsedJson }),
      });
      const body = await res.json();
      if (!res.ok) {
        setImportError(body?.error?.message ?? "Import failed.");
        setImporting(false);
        return;
      }
      setImportPreview(body);
      if (commit) {
        await fetchFiltered();
      }
    } catch {
      setImportError("Failed to reach import endpoint.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Question Bank & Governance</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Author, version, import, and review SAA-C03 questions. Only human-approved items
            are eligible for production exam assembly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setImportPreview(null);
              setImportError(null);
              setImportOpen(true);
            }}
            data-testid="open-import-btn"
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            Import JSON
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/questions/export?approvedOnly=true" download>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export Shareable Bank
            </a>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            data-testid="open-create-question-btn"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Question Draft
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-5">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="relative md:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void fetchFiltered({ q: search });
                }}
                placeholder="Search scenario text, task ID, or key..."
                aria-label="Search questions"
                className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                void fetchFiltered({ status: e.target.value });
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">DRAFT</option>
              <option value="SCHEMA_VALID">SCHEMA_VALID</option>
              <option value="TECHNICALLY_CHECKED">TECHNICALLY_CHECKED</option>
              <option value="HUMAN_REVIEW">HUMAN_REVIEW</option>
              <option value="APPROVED">APPROVED</option>
              <option value="QUARANTINED">QUARANTINED</option>
              <option value="REJECTED">REJECTED</option>
            </select>

            <div className="flex gap-2">
              <select
                aria-label="Filter by domain"
                value={domainFilter}
                onChange={(e) => {
                  setDomainFilter(e.target.value);
                  void fetchFiltered({ domain: e.target.value });
                }}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="ALL">All Domains</option>
                {DOMAIN_IDS.map((d) => (
                  <option key={d} value={d}>
                    {d} — {DOMAINS[d].shortTitle}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchFiltered()}
              >
                Filter
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Question List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Production & Draft Bank ({total} questions)
          </CardTitle>
          <CardDescription>
            Synthetic test fixtures are hidden here so production counts stay strictly accurate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-slate-600">Loading questions...</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No questions match these filters.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((item) => (
                <div
                  key={item.questionId}
                  className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-start"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusVariant(item.status)}>{item.status}</Badge>
                      <Badge variant="outline">
                        {item.domainId} • Task {item.taskId}
                      </Badge>
                      <Badge variant="secondary">
                        {item.type} • {item.difficulty}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        v{item.version} ({item.versionCount} total) • {item.evidenceCount}{" "}
                        citation(s)
                      </span>
                      {item.authoredBy.kind === "ai" && (
                        <Badge variant="outline">
                          AI ({item.authoredBy.provider}/{item.authoredBy.model})
                        </Badge>
                      )}
                    </div>
                    <p className="line-clamp-2 text-sm text-slate-900 dark:text-slate-100">
                      {item.stem}
                    </p>
                    <p className="text-xs text-slate-500">
                      Guide Rev {item.guideRevision} • Last verified:{" "}
                      {item.lastVerifiedAt
                        ? item.lastVerifiedAt.slice(0, 10)
                        : "Unverified"}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/admin/questions/${item.questionId}`}>
                        Inspect / Review
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Draft Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New SAA-C03 Question Draft</DialogTitle>
            <DialogDescription>
              Drafts never auto-approve. After creating a draft, inspect it and approve through
              the human review gate.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="mt-3 space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="text-xs font-medium">Domain</span>
                <select
                  value={newDomain}
                  onChange={(e) => {
                    const nextDom = e.target.value as DomainId;
                    setNewDomain(nextDom);
                    const firstTask = DOMAIN_TASKS.find((t) => t.domainId === nextDom);
                    if (firstTask) setNewTask(firstTask.taskId);
                    setNewSourceUrl(DOMAINS[nextDom].sourceUrl);
                  }}
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  {DOMAIN_IDS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium">Task</span>
                <select
                  value={newTask}
                  onChange={(e) => setNewTask(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  {tasksForDomain.map((t) => (
                    <option key={t.taskId} value={t.taskId}>
                      {t.taskId}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium">Difficulty</span>
                <select
                  value={newDifficulty}
                  onChange={(e) =>
                    setNewDifficulty(e.target.value as "easy" | "medium" | "hard")
                  }
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium">Type</span>
                <select
                  value={newType}
                  onChange={(e) =>
                    handleTypeChange(e.target.value as "single" | "multiple")
                  }
                  className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="single">Single (4 opts)</option>
                  <option value="multiple">Multiple (5 opts)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium">Scenario Stem (min 20 chars)</span>
              <textarea
                required
                minLength={20}
                rows={3}
                value={newStem}
                onChange={(e) => setNewStem(e.target.value)}
                data-testid="create-stem-input"
                className="w-full rounded border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
              />
            </label>

            <div className="space-y-2">
              <p className="text-xs font-medium">
                Answer Options & Per-Option Explanations (check correct answer
                {newType === "multiple" ? "s" : ""})
              </p>
              {newOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  className="space-y-1.5 rounded border border-slate-200 p-2.5 dark:border-slate-700"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type={newType === "single" ? "radio" : "checkbox"}
                      name="new-correct-option"
                      checked={opt.isCorrect}
                      onChange={() => {
                        setNewOptions((prev) =>
                          prev.map((item, i) =>
                            newType === "single"
                              ? { ...item, isCorrect: i === idx }
                              : i === idx
                                ? { ...item, isCorrect: !item.isCorrect }
                                : item
                          )
                        );
                      }}
                    />
                    <input
                      required
                      placeholder={`Option ${idx + 1} text`}
                      value={opt.text}
                      onChange={(e) =>
                        setNewOptions((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, text: e.target.value } : item
                          )
                        )
                      }
                      data-testid={`create-opt-text-${idx}`}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <input
                    required
                    placeholder={`Why Option ${idx + 1} is right or wrong`}
                    value={opt.explanation}
                    onChange={(e) =>
                      setNewOptions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, explanation: e.target.value } : item
                        )
                      )
                    }
                    data-testid={`create-opt-exp-${idx}`}
                    className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Winning Rationale</span>
                <textarea
                  required
                  rows={2}
                  value={newWinningRationale}
                  onChange={(e) => setNewWinningRationale(e.target.value)}
                  data-testid="create-rationale-input"
                  className="w-full rounded border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Deciding Rule</span>
                <textarea
                  required
                  rows={2}
                  value={newDecidingRule}
                  onChange={(e) => setNewDecidingRule(e.target.value)}
                  data-testid="create-rule-input"
                  className="w-full rounded border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </label>
            </div>

            <div className="space-y-2 rounded border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-xs font-semibold">Official AWS Source Citation (required to approve)</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  placeholder="AWS Doc Title"
                  value={newSourceTitle}
                  onChange={(e) => setNewSourceTitle(e.target.value)}
                  data-testid="create-source-title"
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  placeholder="https://docs.aws.amazon.com/..."
                  value={newSourceUrl}
                  onChange={(e) => setNewSourceUrl(e.target.value)}
                  data-testid="create-source-url"
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <input
                placeholder="Supporting fact summary from official AWS docs"
                value={newSourceFact}
                onChange={(e) => setNewSourceFact(e.target.value)}
                data-testid="create-source-fact"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            {createError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {createError}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creating} data-testid="submit-create-question">
                {creating ? "Saving Draft..." : "Save Draft"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import JSON Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import Question Bank (JSON)</DialogTitle>
            <DialogDescription>
              Validate before committing. Imported questions always enter{" "}
              <strong>HUMAN_REVIEW</strong> and are sanitized against HTML injection.
            </DialogDescription>
          </DialogHeader>

          <textarea
            rows={8}
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            placeholder='Paste JSON bundle {"questions": [...]} or JSON array [...]'
            data-testid="import-json-textarea"
            className="mt-3 w-full rounded border border-slate-300 bg-white p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
          />

          {importError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700">
              {importError}
            </p>
          )}

          {importPreview && (
            <div
              data-testid="import-preview-result"
              className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/60"
            >
              <p>
                Provided: <strong>{importPreview.totalProvided}</strong> • Valid:{" "}
                <strong>{importPreview.validCount}</strong> • Duplicates:{" "}
                <strong>{importPreview.duplicateCount}</strong> • Errors:{" "}
                <strong>{importPreview.errorCount}</strong>
                {importPreview.committed && (
                  <>
                    {" "}
                    • Imported: <strong>{importPreview.importedCount}</strong>
                  </>
                )}
              </p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">{importPreview.note}</p>
              {importPreview.errors.length > 0 && (
                <ul className="mt-2 list-disc pl-4 text-red-700 dark:text-red-400">
                  {importPreview.errors.slice(0, 5).map((e) => (
                    <li key={`${e.index}-${e.message}`}>
                      Item #{e.index + 1}: {e.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={importing}
              onClick={() => void handleImport(false)}
              data-testid="import-preview-btn"
            >
              Preview Validation
            </Button>
            <Button
              type="button"
              disabled={importing}
              onClick={() => void handleImport(true)}
              data-testid="import-commit-btn"
            >
              {importing ? "Importing..." : "Commit Non-Duplicates"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
