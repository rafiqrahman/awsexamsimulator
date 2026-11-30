"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Clock, Flag } from "lucide-react";
import type { ActiveExamSessionView } from "@/lib/schemas/exam";
import { computeClockOffsetMs, computeRemainingMs, formatDurationHMS } from "@/lib/time/clock";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type FilterMode = "all" | "unanswered" | "flagged";

export function ExamReviewScreen({
  initialSession,
}: {
  initialSession: ActiveExamSessionView;
}) {
  const router = useRouter();
  const [filter, setFilter] = React.useState<FilterMode>("all");
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const autoSubmittedRef = React.useRef(false);

  const offsetRef = React.useRef<number>(0);
  const [remainingMs, setRemainingMs] = React.useState<number>(() => {
    if (!initialSession.deadlineAt) return initialSession.durationMinutes * 60_000;
    const deadlineMs = Date.parse(initialSession.deadlineAt);
    const serverMs = Date.parse(initialSession.serverNow);
    return Number.isNaN(deadlineMs) || Number.isNaN(serverMs)
      ? initialSession.durationMinutes * 60_000
      : Math.max(0, deadlineMs - serverMs);
  });

  React.useEffect(() => {
    if (initialSession.status === "SUBMITTED" || initialSession.status === "TIMED_OUT") {
      router.replace(`/exam/${initialSession.id}/results`);
    } else if (initialSession.status === "READY" || initialSession.status === "CREATED") {
      router.replace(`/exam/${initialSession.id}/instructions`);
    }
  }, [initialSession.id, initialSession.status, router]);

  const handleSubmit = React.useCallback(
    async (reason: "user_submit" | "timeout") => {
      if (submitting) return;
      setSubmitting(true);
      try {
        await fetch(`/api/exams/${initialSession.id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        });
        router.replace(`/exam/${initialSession.id}/results`);
      } catch {
        setSubmitting(false);
      }
    },
    [initialSession.id, router, submitting]
  );

  React.useEffect(() => {
    if (initialSession.status !== "IN_PROGRESS" || !initialSession.deadlineAt) return;
    offsetRef.current = computeClockOffsetMs(initialSession.serverNow, Date.now());
    const tick = () => {
      const rem = computeRemainingMs(
        initialSession.deadlineAt!,
        Date.now(),
        offsetRef.current
      );
      setRemainingMs(rem);
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit("timeout");
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [handleSubmit, initialSession.deadlineAt, initialSession.serverNow, initialSession.status]);

  const answeredCount = initialSession.items.filter(
    (i) => i.selectedOptionIds.length > 0
  ).length;
  const unansweredCount = initialSession.items.length - answeredCount;
  const flaggedCount = initialSession.items.filter((i) => i.isFlagged).length;

  const filteredItems = initialSession.items.filter((item) => {
    if (filter === "unanswered") return item.selectedOptionIds.length === 0;
    if (filter === "flagged") return item.isFlagged;
    return true;
  });

  return (
    <div className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        {initialSession.useTestFixtures && (
          <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-200">
            SYNTHETIC TEST FIXTURES — ENGINE VERIFICATION ONLY
          </div>
        )}
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div>
            <h1 className="text-base font-semibold">Exam Review — {initialSession.examCode}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {answeredCount} answered • {unansweredCount} unanswered • {flaggedCount} flagged
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div
              role="timer"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              {formatDurationHMS(Math.ceil(remainingMs / 1000))}
            </div>
            <Button
              type="button"
              variant="primary"
              onClick={() => setSubmitOpen(true)}
              disabled={submitting}
              data-testid="review-submit-button"
            >
              Submit Exam
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2" role="group" aria-label="Filter questions">
            <Button
              type="button"
              size="sm"
              variant={filter === "all" ? "primary" : "outline"}
              onClick={() => setFilter("all")}
            >
              All ({initialSession.items.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filter === "unanswered" ? "primary" : "outline"}
              onClick={() => setFilter("unanswered")}
            >
              Unanswered ({unansweredCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filter === "flagged" ? "primary" : "outline"}
              onClick={() => setFilter("flagged")}
            >
              Flagged ({flaggedCount})
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => router.push(`/exam/${initialSession.id}`)}
          >
            Return to Questions
          </Button>
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            No questions match this filter.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7">
            {filteredItems.map((item) => {
              const answered = item.selectedOptionIds.length > 0;
              return (
                <button
                  key={item.sessionItemId}
                  type="button"
                  onClick={() =>
                    router.push(`/exam/${initialSession.id}?q=${item.position}`)
                  }
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors hover:border-[#1e3a5f]",
                    answered
                      ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/40"
                      : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-semibold">Q{item.position}</span>
                    {item.isFlagged && (
                      <Flag
                        className="h-3.5 w-3.5 fill-amber-500 text-amber-600"
                        aria-label="Flagged"
                      />
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                    {answered ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        Answered
                      </>
                    ) : (
                      <>
                        <Circle className="h-3.5 w-3.5 text-slate-400" />
                        Unanswered
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Finalize and Grade Exam?</DialogTitle>
            <DialogDescription>
              You have answered {answeredCount} of {initialSession.totalQuestions} questions
              ({unansweredCount} unanswered, {flaggedCount} flagged). Unanswered questions are
              graded as incorrect with no negative penalty.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSubmitOpen(false)}>
              Back to Review
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={submitting}
              onClick={() => void handleSubmit("user_submit")}
              data-testid="confirm-review-submit"
            >
              {submitting ? "Submitting..." : "Confirm Submit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
