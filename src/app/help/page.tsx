import { ExternalLink } from "lucide-react";
import {
  DOMAIN_IDS,
  DOMAIN_TASKS,
  DOMAINS,
  EXAM_GUIDE_METADATA,
  FULL_EXAM_QUOTAS,
} from "@/lib/exam/blueprint";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function HelpPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            SAA-C03 Blueprint, Scoring & Keyboard Guide
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Independent AWS-style practice simulator aligned to official AWS SAA-C03 Exam Guide
            Revision {EXAM_GUIDE_METADATA.guideRevision} ({EXAM_GUIDE_METADATA.publishedDate}).
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Unofficial Simulator & Scoring Notice</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            <p>
              This application is an <strong>independent local practice simulator</strong> and is
              not affiliated with, endorsed by, or modeled on proprietary exam items from Amazon
              Web Services or Pearson VUE.
            </p>
            <p>
              <strong>Critical scoring note:</strong> AWS&apos;s published passing score of{" "}
              <strong>720</strong> (on a 100–1000 scale) is a proprietary psychometric scaled
              score — it is <strong>NOT</strong> equal to 72% raw correct. This simulator displays
              your exact raw percentage across all 65 questions as your primary learning metric,
              plus a secondary simulated 50-item scored percentage.
            </p>
            <div className="flex flex-wrap gap-4 pt-2 text-xs">
              <a
                href={EXAM_GUIDE_METADATA.guideUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
              >
                Official SAA-C03 Exam Guide <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={EXAM_GUIDE_METADATA.inScopeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
              >
                In-Scope AWS Services <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={EXAM_GUIDE_METADATA.outOfScopeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
              >
                Out-of-Scope Services <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={EXAM_GUIDE_METADATA.revisionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
              >
                Exam Guide Revisions <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Deterministic Full Exam Quotas (65 Questions / 130 Minutes)
            </CardTitle>
            <CardDescription>
              50 internally scored + 15 hidden pilot questions per full simulation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {DOMAIN_IDS.map((id) => {
              const domain = DOMAINS[id];
              const quota = FULL_EXAM_QUOTAS[id];
              const tasks = DOMAIN_TASKS.filter((t) => t.domainId === id);
              return (
                <div
                  key={id}
                  className="rounded-md border border-slate-200 p-4 dark:border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {id} — {domain.title} ({domain.weightPercent}%)
                    </h3>
                    <Badge variant="secondary">
                      {quota.scored} scored + {quota.pilot} pilot = {quota.total} total
                    </Badge>
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    {tasks.map((t) => (
                      <li key={t.taskId}>
                        <strong>Task {t.taskId}:</strong> {t.title} — {t.description}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Exam Keyboard Shortcuts</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <kbd className="rounded border px-1.5 py-0.5 text-xs">→</kbd> or{" "}
              <kbd className="rounded border px-1.5 py-0.5 text-xs">n</kbd> — Next question
            </div>
            <div>
              <kbd className="rounded border px-1.5 py-0.5 text-xs">←</kbd> or{" "}
              <kbd className="rounded border px-1.5 py-0.5 text-xs">p</kbd> — Previous question
            </div>
            <div>
              <kbd className="rounded border px-1.5 py-0.5 text-xs">f</kbd> — Mark / Unmark for
              Review
            </div>
            <div>
              <kbd className="rounded border px-1.5 py-0.5 text-xs">g</kbd> — Open Question
              Navigator
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
