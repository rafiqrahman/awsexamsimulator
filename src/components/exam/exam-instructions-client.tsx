"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Clock, ShieldCheck } from "lucide-react";
import type { ActiveExamSessionView } from "@/lib/schemas/exam";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function ExamInstructionsClient({
  session,
}: {
  session: ActiveExamSessionView;
}) {
  const router = useRouter();
  const [starting, setStarting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleStart() {
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/exams/${session.id}/start`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error?.message ?? "Failed to start exam session.");
        setStarting(false);
        return;
      }
      router.replace(`/exam/${session.id}`);
    } catch {
      setError("Could not reach the local server to start the exam.");
      setStarting(false);
    }
  }

  const avgMinPerQ = (session.durationMinutes / session.totalQuestions).toFixed(1);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Exam Instructions</h1>
        {session.useTestFixtures && (
          <Badge variant="warning">SYNTHETIC TEST FIXTURES — ENGINE TEST ONLY</Badge>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            {session.examCode} —{" "}
            {session.mode === "strict_full"
              ? "Full Strict Mock Examination"
              : "Timed Practice Set"}
          </CardTitle>
          <CardDescription>
            Review these rules carefully. Time does not start until you click{" "}
            <strong>Start Exam</strong> below.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-slate-700 dark:text-slate-300">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Questions</p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {session.totalQuestions}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Duration</p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {session.durationMinutes} minutes
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-xs text-slate-500">Pacing Guide</p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                ~{avgMinPerQ} min / question
              </p>
            </div>
          </div>

          <ul className="list-disc space-y-2 pl-5 leading-6">
            <li>
              <strong>Two question formats:</strong> Multiple choice (Select ONE of 4) and
              multiple response (Select TWO or more from 5+). Multiple-response questions require
              an exact match with no partial credit.
            </li>
            {session.mode === "strict_full" && (
              <li>
                <strong>Hidden pilot simulation:</strong> 50 questions are internally designated
                as simulated scored items and 15 as hidden pilot items. Pilot status is never
                shown during the exam.
              </li>
            )}
            <li>
              <strong>Strict exam secrecy:</strong> Correct answers, explanations, and citations
              remain locked on the server until you submit or time expires.
            </li>
            <li>
              <strong>Authoritative local timer:</strong> Refreshing the browser, switching tabs,
              or leaving the page will <strong>not</strong> pause or reset the countdown. Your
              answers autosave locally and to SQLite.
            </li>
            <li>
              <strong>No penalty for guessing:</strong> Unanswered questions are graded as
              incorrect. Use <em>Mark for Review</em> to flag uncertain questions and revisit them
              from the Navigator or Review screen.
            </li>
          </ul>

          <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1e3a5f] dark:text-blue-400" />
            <p>
              This session runs completely locally with an immutable question snapshot and zero
              remote AI/provider calls.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push("/exam/setup")}
            >
              Back to Setup
            </Button>
            <Button
              type="button"
              size="lg"
              disabled={starting}
              onClick={() => void handleStart()}
              data-testid="start-exam-button"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              {starting ? "Starting Timer..." : "Start Exam"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
