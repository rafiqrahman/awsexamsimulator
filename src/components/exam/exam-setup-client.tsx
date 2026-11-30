"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FlaskConical, PlayCircle, Trash2 } from "lucide-react";
import {
  DOMAIN_IDS,
  DOMAINS,
  EXAM_PRESETS,
  type DomainId,
  type ExamMode,
} from "@/lib/exam/blueprint";
import type { BankSummary } from "@/server/exam/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface ErrorDetails {
  code: string;
  message: string;
  shortfalls?: Record<DomainId, number>;
  available?: Record<DomainId, number>;
  required?: Record<DomainId, number>;
}

export function ExamSetupClient({ initialBank }: { initialBank: BankSummary }) {
  const router = useRouter();
  const [bank, setBank] = React.useState<BankSummary>(initialBank);
  const [mode, setMode] = React.useState<ExamMode>("strict_full");
  const [loading, setLoading] = React.useState(false);
  const [fixtureBusy, setFixtureBusy] = React.useState(false);
  const [error, setError] = React.useState<ErrorDetails | null>(null);

  const selectedPreset = EXAM_PRESETS[mode];

  async function createExam(useTestFixtures: boolean) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          useTestFixtures,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError({
          code: data?.error?.code ?? "CREATE_FAILED",
          message: data?.error?.message ?? "Unable to create exam session.",
          shortfalls: data?.error?.details?.shortfalls,
          available: data?.error?.details?.available,
          required: data?.error?.details?.required,
        });
        setLoading(false);
        return;
      }

      router.push(`/exam/${data.id}/instructions`);
    } catch {
      setError({
        code: "NETWORK_ERROR",
        message: "Could not reach the local simulator server.",
      });
      setLoading(false);
    }
  }

  async function handleFixtureAction(action: "seed" | "clear") {
    setFixtureBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/dev/test-fixtures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (res.ok && data.bank) {
        setBank(data.bank);
      }
    } finally {
      setFixtureBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configure Mock Exam</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Choose an exam preset. Strict exams freeze an immutable question snapshot locally and
          make zero external AI or network calls while running.
        </p>
      </div>

      {/* Mode Selection */}
      <div className="grid gap-4 md:grid-cols-3">
        {(Object.keys(EXAM_PRESETS) as ExamMode[]).map((presetKey) => {
          const preset = EXAM_PRESETS[presetKey];
          const active = mode === presetKey;
          return (
            <button
              key={presetKey}
              type="button"
              onClick={() => {
                setMode(presetKey);
                setError(null);
              }}
              data-testid={`preset-${presetKey}`}
              className={cn(
                "flex flex-col items-start rounded-lg border p-4 text-left transition-colors",
                active
                  ? "border-2 border-[#1e3a5f] bg-[#e0eaf5]/40 dark:border-blue-500 dark:bg-blue-950/30"
                  : "border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900"
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {preset.label}
                </span>
                {preset.isFullSimulation ? (
                  <Badge variant="default">Official Length</Badge>
                ) : (
                  <Badge variant="outline">Custom Practice</Badge>
                )}
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
                {preset.description}
              </p>
              <div className="mt-3 text-xs font-medium text-slate-800 dark:text-slate-200">
                {preset.totalQuestions} questions • {preset.durationMinutes} minutes
              </div>
            </button>
          );
        })}
      </div>

      {/* Production Approved Bank Readiness */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Production Exam Assembly — Approved Bank Quotas ({selectedPreset.label})
          </CardTitle>
          <CardDescription>
            Production exams only draw from human-approved, non-fixture questions. Unapproved
            drafts are never silently included.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {DOMAIN_IDS.map((d) => {
              const req = selectedPreset.quotas[d].total;
              const avail = bank.productionApprovedByDomain[d];
              const short = Math.max(0, req - avail);
              return (
                <div
                  key={d}
                  className="rounded-md border border-slate-200 p-3 dark:border-slate-700"
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>
                      {d} ({DOMAINS[d].shortTitle})
                    </span>
                    <Badge variant={short === 0 ? "success" : "warning"}>
                      {avail}/{req}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {short === 0 ? "Quota satisfied" : `Short by ${short}`}
                  </p>
                </div>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              data-testid="setup-error-alert"
              className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{error.code}</p>
                  <p className="mt-0.5">{error.message}</p>
                  {error.shortfalls && (
                    <ul className="mt-2 grid grid-cols-2 gap-1 text-xs sm:grid-cols-4">
                      {DOMAIN_IDS.map((d) => (
                        <li key={d}>
                          {d}: short by <strong>{error.shortfalls![d]}</strong> (
                          {error.available?.[d] ?? 0}/{error.required?.[d] ?? 0})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={loading}
              onClick={() => void createExam(false)}
              data-testid="start-production-exam-btn"
            >
              <PlayCircle className="h-4 w-4" aria-hidden="true" />
              Prepare Production Exam ({selectedPreset.totalQuestions} Questions)
            </Button>
            <span className="text-xs text-slate-600 dark:text-slate-400">
              Real approved questions available: <strong>{bank.productionApprovedTotal}</strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Isolated M1 Synthetic Engine Verification Panel */}
      <Card className="border-amber-300 dark:border-amber-800">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FlaskConical className="h-4 w-4 text-amber-600" aria-hidden="true" />
              M1 Exam Engine Testing — Synthetic Test Fixtures Only
            </CardTitle>
            <Badge variant="warning">Non-Production Fixtures</Badge>
          </div>
          <CardDescription>
            Verify the 65-question / 130-minute timer, 50/15 hidden pilot split, autosave, reload
            recovery, and review screens using clearly badged synthetic test items. These items
            are <strong>never</strong> counted as verified AWS production questions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-sm text-slate-700 dark:text-slate-300">
            Seeded synthetic test fixtures:{" "}
            <strong data-testid="setup-fixture-count">{bank.testFixtureApprovedTotal}</strong>{" "}
            (D1: {bank.testFixtureApprovedByDomain.D1}, D2: {bank.testFixtureApprovedByDomain.D2},
            D3: {bank.testFixtureApprovedByDomain.D3}, D4: {bank.testFixtureApprovedByDomain.D4})
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {bank.testFixtureApprovedTotal < 65 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={fixtureBusy}
                onClick={() => void handleFixtureAction("seed")}
                data-testid="seed-fixtures-btn"
              >
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                {fixtureBusy ? "Seeding..." : "Seed 80 Synthetic Test Fixtures"}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="primary"
                  disabled={loading}
                  onClick={() => void createExam(true)}
                  data-testid="start-fixture-exam-btn"
                >
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  Launch Synthetic Test-Fixture Exam ({selectedPreset.totalQuestions}q)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fixtureBusy}
                  onClick={() => void handleFixtureAction("clear")}
                  data-testid="clear-fixtures-btn"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Clear Test Fixtures
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
