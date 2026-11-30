"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Flag,
  Grid3X3,
  LogOut,
  WifiOff,
} from "lucide-react";
import type { ActiveExamItemView, ActiveExamSessionView } from "@/lib/schemas/exam";
import {
  enqueuePendingAnswer,
  listPendingAnswers,
  removePendingAnswer,
} from "@/lib/exam/offline-queue";
import { computeClockOffsetMs, computeRemainingMs, formatDurationHMS } from "@/lib/time/clock";
import { Badge } from "@/components/ui/badge";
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

type SyncState = "saved" | "saving" | "offline";

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G"];
const WARNING_THRESHOLDS_MIN = [30, 10, 5];

export function ExamWorkspace({
  initialSession,
}: {
  initialSession: ActiveExamSessionView;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [session, setSession] = React.useState<ActiveExamSessionView>(initialSession);
  const [items, setItems] = React.useState<ActiveExamItemView[]>(initialSession.items);

  const initialQuestionParam = Number(searchParams?.get("q") ?? "1");
  const initialIndex =
    Number.isInteger(initialQuestionParam) &&
    initialQuestionParam >= 1 &&
    initialQuestionParam <= initialSession.items.length
      ? initialQuestionParam - 1
      : 0;

  const [currentIndex, setCurrentIndex] = React.useState<number>(initialIndex);
  const [syncState, setSyncState] = React.useState<SyncState>("saved");
  const [syncMessage, setSyncMessage] = React.useState<string>("All changes saved");
  const [isLocked, setIsLocked] = React.useState<boolean>(
    initialSession.status !== "IN_PROGRESS"
  );
  const [timeoutBanner, setTimeoutBanner] = React.useState<string | null>(null);
  const [navOpen, setNavOpen] = React.useState(false);
  const [exitOpen, setExitOpen] = React.useState(false);
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [warningsEnabled, setWarningsEnabled] = React.useState(true);
  const [activeWarning, setActiveWarning] = React.useState<string | null>(null);

  const shownWarningsRef = React.useRef<Set<number>>(new Set());
  const autoSubmitTriggeredRef = React.useRef<boolean>(false);
  const clockOffsetRef = React.useRef<number>(0);
  const debounceTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  // Pure server-derived initial remaining time (hydration-safe and pure during render)
  const [remainingMs, setRemainingMs] = React.useState<number>(() => {
    if (!initialSession.deadlineAt) return initialSession.durationMinutes * 60_000;
    const deadlineMs = Date.parse(initialSession.deadlineAt);
    const serverMs = Date.parse(initialSession.serverNow);
    return Number.isNaN(deadlineMs) || Number.isNaN(serverMs)
      ? initialSession.durationMinutes * 60_000
      : Math.max(0, deadlineMs - serverMs);
  });

  // Redirect if session is already finalized or not started
  React.useEffect(() => {
    if (session.status === "SUBMITTED" || session.status === "TIMED_OUT") {
      router.replace(`/exam/${session.id}/results`);
    } else if (session.status === "READY" || session.status === "CREATED") {
      router.replace(`/exam/${session.id}/instructions`);
    }
  }, [router, session.id, session.status]);

  // Keep local state updated on initial mount if IndexedDB has unsynced writes from an offline hiccup
  const flushAnswerToServer = React.useCallback(
    async (payload: {
      sessionItemId: string;
      selectedOptionIds: string[];
      isFlagged: boolean;
      answerRevision: number;
    }) => {
      setSyncState("saving");
      setSyncMessage("Saving...");
      try {
        const res = await fetch(
          `/api/exams/${session.id}/answers/${payload.sessionItemId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              selectedOptionIds: payload.selectedOptionIds,
              isFlagged: payload.isFlagged,
              answerRevision: payload.answerRevision,
            }),
          }
        );

        if (res.status === 409) {
          const errBody = (await res.json().catch(() => null)) as {
            error?: { code?: string; message?: string };
          } | null;
          if (
            errBody?.error?.code === "EXAM_EXPIRED" ||
            errBody?.error?.code === "EXAM_ALREADY_FINALIZED"
          ) {
            setIsLocked(true);
            setTimeoutBanner(
              errBody.error.message ??
                "Exam time has expired and your session has been automatically submitted."
            );
            await removePendingAnswer(session.id, payload.sessionItemId);
            router.replace(`/exam/${session.id}/results`);
            return;
          }
        }

        if (!res.ok) {
          throw new Error(`Save failed (${res.status})`);
        }

        await removePendingAnswer(session.id, payload.sessionItemId);
        setSyncState("saved");
        setSyncMessage("Saved");
      } catch {
        setSyncState("offline");
        setSyncMessage("Offline — queued locally");
      }
    },
    [router, session.id]
  );

  // Reconcile any queued IndexedDB writes on mount or reconnect
  const flushAllQueued = React.useCallback(async () => {
    const pending = await listPendingAnswers(session.id);
    if (pending.length === 0) return;
    for (const entry of pending) {
      await flushAnswerToServer({
        sessionItemId: entry.sessionItemId,
        selectedOptionIds: entry.selectedOptionIds,
        isFlagged: entry.isFlagged,
        answerRevision: entry.answerRevision,
      });
    }
  }, [flushAnswerToServer, session.id]);

  React.useEffect(() => {
    let active = true;
    const syncIfNeeded = async () => {
      if (!active) return;
      await flushAllQueued();
    };
    const timer = setTimeout(() => {
      void syncIfNeeded();
    }, 0);
    const onOnline = () => {
      void syncIfNeeded();
    };
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [flushAllQueued]);

  const handleSubmit = React.useCallback(
    async (reason: "user_submit" | "timeout") => {
      if (submitting) return;
      setSubmitting(true);
      setIsLocked(true);

      // Cancel pending debounce timers and flush immediately before finalizing
      for (const timer of debounceTimersRef.current.values()) {
        clearTimeout(timer);
      }
      debounceTimersRef.current.clear();

      if (reason === "user_submit") {
        await flushAllQueued();
      }

      try {
        const res = await fetch(`/api/exams/${session.id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        });
        if (res.ok || res.status === 409) {
          setSession((prev) => ({
            ...prev,
            status: reason === "timeout" ? "TIMED_OUT" : "SUBMITTED",
          }));
          router.replace(`/exam/${session.id}/results`);
          return;
        }
        setSubmitting(false);
        setIsLocked(false);
      } catch {
        setSubmitting(false);
        if (reason === "user_submit") {
          setIsLocked(false);
        }
      }
    },
    [flushAllQueued, router, session.id, submitting]
  );

  // Authoritative deadline countdown (immune to tab throttling)
  React.useEffect(() => {
    if (session.status !== "IN_PROGRESS" || !session.deadlineAt) return;

    clockOffsetRef.current = computeClockOffsetMs(session.serverNow, Date.now());

    const tick = () => {
      const rem = computeRemainingMs(
        session.deadlineAt!,
        Date.now(),
        clockOffsetRef.current
      );
      setRemainingMs(rem);

      if (warningsEnabled && rem > 0) {
        const remMin = rem / 60_000;
        for (const threshold of WARNING_THRESHOLDS_MIN) {
          if (remMin <= threshold && !shownWarningsRef.current.has(threshold)) {
            shownWarningsRef.current.add(threshold);
            setActiveWarning(`${threshold} minutes remaining.`);
            break;
          }
        }
      }

      if (rem <= 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        setIsLocked(true);
        setTimeoutBanner("Time expired (00:00:00). Submitting your exam automatically...");
        void handleSubmit("timeout");
      }
    };

    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [handleSubmit, session.deadlineAt, session.serverNow, session.status, warningsEnabled]);

  const schedulePersist = React.useCallback(
    (updatedItem: ActiveExamItemView) => {
      const payload = {
        sessionItemId: updatedItem.sessionItemId,
        selectedOptionIds: updatedItem.selectedOptionIds,
        isFlagged: updatedItem.isFlagged,
        answerRevision: updatedItem.answerRevision,
      };

      void enqueuePendingAnswer({
        sessionId: session.id,
        ...payload,
      });

      const existingTimer = debounceTimersRef.current.get(updatedItem.sessionItemId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      setSyncState("saving");
      setSyncMessage("Saving...");

      const timer = setTimeout(() => {
        debounceTimersRef.current.delete(updatedItem.sessionItemId);
        void flushAnswerToServer(payload);
      }, 250);

      debounceTimersRef.current.set(updatedItem.sessionItemId, timer);
    },
    [flushAnswerToServer, session.id]
  );

  const currentItem = items[currentIndex];

  const handleSelectOption = React.useCallback(
    (optionId: string) => {
      if (isLocked || !currentItem) return;

      setItems((prev) => {
        const next = [...prev];
        const target = next[currentIndex];
        if (!target) return prev;

        let nextSelected: string[];
        if (target.type === "single") {
          nextSelected = [optionId];
        } else {
          const exists = target.selectedOptionIds.includes(optionId);
          if (exists) {
            nextSelected = target.selectedOptionIds.filter((id) => id !== optionId);
          } else {
            if (target.selectedOptionIds.length >= target.selectionCount) {
              // Enforce strict selection cap (Spec §5.2)
              return prev;
            }
            nextSelected = [...target.selectedOptionIds, optionId];
          }
        }

        const updated: ActiveExamItemView = {
          ...target,
          selectedOptionIds: nextSelected,
          answerRevision: target.answerRevision + 1,
        };
        next[currentIndex] = updated;
        schedulePersist(updated);
        return next;
      });
    },
    [currentIndex, currentItem, isLocked, schedulePersist]
  );

  const handleToggleFlag = React.useCallback(() => {
    if (isLocked || !currentItem) return;

    setItems((prev) => {
      const next = [...prev];
      const target = next[currentIndex];
      if (!target) return prev;

      const updated: ActiveExamItemView = {
        ...target,
        isFlagged: !target.isFlagged,
        answerRevision: target.answerRevision + 1,
      };
      next[currentIndex] = updated;
      schedulePersist(updated);
      return next;
    });
  }, [currentIndex, currentItem, isLocked, schedulePersist]);

  // Keyboard navigation (Spec §5.2 & §17.3)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (navOpen || exitOpen || submitOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (e.key === "ArrowRight" || e.key === "n") {
        setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key === "ArrowLeft" || e.key === "p") {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "f") {
        e.preventDefault();
        handleToggleFlag();
      } else if (e.key === "g") {
        e.preventDefault();
        setNavOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exitOpen, handleToggleFlag, items.length, navOpen, submitOpen]);

  const answeredCount = items.filter((i) => i.selectedOptionIds.length > 0).length;
  const unansweredCount = items.length - answeredCount;
  const flaggedCount = items.filter((i) => i.isFlagged).length;
  const remainingSeconds = Math.ceil(remainingMs / 1000);

  if (!currentItem) {
    return (
      <div className="p-8 text-center text-slate-600">
        No questions available in this exam session.
      </div>
    );
  }

  const isMultiAtCap =
    currentItem.type === "multiple" &&
    currentItem.selectedOptionIds.length >= currentItem.selectionCount;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-page)] text-[var(--text-primary)]">
      {/* Distraction-free Strict Exam Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        {session.useTestFixtures && (
          <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-200">
            SYNTHETIC TEST FIXTURES — ENGINE VERIFICATION ONLY (Not verified AWS production questions)
          </div>
        )}

        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {session.examCode} {session.mode === "strict_full" ? "Strict Mock Exam" : "Timed Practice"}
            </span>
            <span
              data-testid="question-counter"
              className="rounded bg-slate-100 px-2.5 py-1 text-sm font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              Question {currentItem.position} of {session.totalQuestions}
            </span>
            <Badge variant={currentItem.type === "multiple" ? "default" : "secondary"}>
              {currentItem.type === "single"
                ? "Select ONE"
                : `Select ${currentItem.selectionCount}`}
            </Badge>
          </div>

          <div className="flex items-center gap-3">
            {/* Sync Status Indicator */}
            <span
              data-testid="sync-status"
              aria-live="polite"
              className={cn(
                "inline-flex items-center gap-1.5 text-xs font-medium",
                syncState === "saved" && "text-emerald-700 dark:text-emerald-400",
                syncState === "saving" && "text-slate-600 dark:text-slate-300",
                syncState === "offline" && "text-amber-700 dark:text-amber-400"
              )}
            >
              {syncState === "offline" && <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
              {syncMessage}
            </span>

            {/* Countdown Timer */}
            <div
              data-testid="exam-timer"
              role="timer"
              aria-label={`Time remaining ${formatDurationHMS(remainingSeconds)}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-sm font-semibold",
                remainingSeconds <= 300
                  ? "border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                  : "border-slate-300 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              )}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>{formatDurationHMS(remainingSeconds)}</span>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setExitOpen(true)}
              aria-label="Leave exam screen"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Exit</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Subdued time warning or timeout banner */}
      {timeoutBanner && (
        <div
          role="alert"
          data-testid="timeout-banner"
          className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-center text-sm font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
        >
          {timeoutBanner}
        </div>
      )}

      {activeWarning && !timeoutBanner && (
        <div
          role="status"
          className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-sm text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2">
            <span>Pacing reminder: {activeWarning}</span>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                className="underline hover:text-slate-950 dark:hover:text-white"
                onClick={() => setActiveWarning(null)}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="underline hover:text-slate-950 dark:hover:text-white"
                onClick={() => {
                  setWarningsEnabled(false);
                  setActiveWarning(null);
                }}
              >
                Disable reminders
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Question Area */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Domain {currentItem.domainId}</span>
              <span aria-hidden="true">•</span>
              <span>Task {currentItem.taskId}</span>
              {currentItem.isFlagged && (
                <Badge variant="warning" className="ml-1 gap-1">
                  <Flag className="h-3 w-3" aria-hidden="true" />
                  Marked for Review
                </Badge>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {answeredCount} of {session.totalQuestions} answered • {flaggedCount} flagged
            </div>
          </div>

          {/* Scenario Stem */}
          <div
            data-testid="question-stem"
            className="mb-6 whitespace-pre-wrap text-base leading-7 text-slate-900 select-text dark:text-slate-100"
          >
            {currentItem.stem}
          </div>

          {/* Multi-response helper */}
          {currentItem.type === "multiple" && (
            <p
              data-testid="multi-select-helper"
              className="mb-4 text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Selected {currentItem.selectedOptionIds.length} of {currentItem.selectionCount}.
              {isMultiAtCap
                ? " Maximum choices selected — uncheck an option to pick a different one."
                : ` Choose ${currentItem.selectionCount} options.`}
            </p>
          )}

          {/* Answer Options */}
          <fieldset
            disabled={isLocked}
            aria-label={`Answer choices for question ${currentItem.position}`}
            className="space-y-3"
          >
            <legend className="sr-only">
              {currentItem.type === "single"
                ? "Select one answer"
                : `Select ${currentItem.selectionCount} answers`}
            </legend>

            {currentItem.options.map((option, optIdx) => {
              const isSelected = currentItem.selectedOptionIds.includes(option.id);
              const isDisabledByCap =
                currentItem.type === "multiple" && !isSelected && isMultiAtCap;
              const letter = OPTION_LETTERS[optIdx] ?? String(optIdx + 1);
              const inputId = `q-${currentItem.sessionItemId}-opt-${option.id}`;

              return (
                <label
                  key={option.id}
                  htmlFor={inputId}
                  data-testid={`option-label-${optIdx}`}
                  className={cn(
                    "flex items-start gap-3.5 rounded-lg border p-4 transition-colors",
                    isSelected
                      ? "border-[#1e3a5f] bg-[#e0eaf5]/60 dark:border-blue-500 dark:bg-blue-950/40"
                      : "border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-500",
                    (isLocked || isDisabledByCap) && "cursor-not-allowed opacity-65",
                    !isLocked && !isDisabledByCap && "cursor-pointer"
                  )}
                >
                  <input
                    id={inputId}
                    type={currentItem.type === "single" ? "radio" : "checkbox"}
                    name={`question-${currentItem.sessionItemId}`}
                    value={option.id}
                    checked={isSelected}
                    disabled={isLocked || isDisabledByCap}
                    onChange={() => handleSelectOption(option.id)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#1e3a5f] dark:accent-blue-500"
                  />
                  <span className="flex-1 text-sm leading-6 text-slate-900 dark:text-slate-100">
                    <span className="mr-2 font-semibold text-slate-700 dark:text-slate-300">
                      {letter}.
                    </span>
                    {option.text}
                  </span>
                </label>
              );
            })}
          </fieldset>
        </div>
      </main>

      {/* Fixed Bottom Controls */}
      <footer className="sticky bottom-0 z-20 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
            >
              Previous
            </Button>

            <Button
              type="button"
              variant={currentItem.isFlagged ? "secondary" : "outline"}
              onClick={handleToggleFlag}
              disabled={isLocked}
              aria-pressed={currentItem.isFlagged}
              data-testid="flag-button"
            >
              <Flag
                className={cn(
                  "h-4 w-4",
                  currentItem.isFlagged && "fill-amber-500 text-amber-600"
                )}
                aria-hidden="true"
              />
              {currentItem.isFlagged ? "Unmark Review" : "Mark for Review"}
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNavOpen(true)}
              data-testid="navigator-button"
            >
              <Grid3X3 className="h-4 w-4" aria-hidden="true" />
              Navigator
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => router.push(`/exam/${session.id}/review`)}
              disabled={isLocked}
            >
              Review Screen
            </Button>

            {currentIndex < items.length - 1 ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => setCurrentIndex((i) => Math.min(items.length - 1, i + 1))}
              >
                Next
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                onClick={() => setSubmitOpen(true)}
                disabled={isLocked || submitting}
              >
                Finish & Submit
              </Button>
            )}
          </div>
        </div>
      </footer>

      {/* Question Navigator Dialog */}
      <Dialog open={navOpen} onOpenChange={setNavOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Question Navigator</DialogTitle>
            <DialogDescription>
              {answeredCount} answered • {unansweredCount} unanswered • {flaggedCount} marked
              for review. Select any question number to jump directly.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              Answered
            </span>
            <span className="inline-flex items-center gap-1">
              <Circle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              Unanswered
            </span>
            <span className="inline-flex items-center gap-1">
              <Flag className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              Flagged
            </span>
          </div>

          <div className="mt-4 grid max-h-80 grid-cols-5 gap-2 overflow-y-auto pr-1 sm:grid-cols-10">
            {items.map((item, idx) => {
              const answered = item.selectedOptionIds.length > 0;
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={item.sessionItemId}
                  type="button"
                  onClick={() => {
                    setCurrentIndex(idx);
                    setNavOpen(false);
                  }}
                  aria-label={`Question ${item.position}, ${answered ? "answered" : "unanswered"}${item.isFlagged ? ", marked for review" : ""}${isCurrent ? ", current" : ""}`}
                  className={cn(
                    "relative flex flex-col items-center justify-center rounded-md border py-2 text-xs font-medium transition-colors",
                    isCurrent &&
                      "border-2 border-[#1e3a5f] ring-2 ring-blue-300 dark:border-blue-400",
                    answered &&
                      !isCurrent &&
                      "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-100",
                    !answered &&
                      !isCurrent &&
                      "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  )}
                >
                  <span>{item.position}</span>
                  <span className="mt-0.5 flex items-center gap-0.5">
                    {answered ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Circle className="h-3 w-3 text-slate-400" />
                    )}
                    {item.isFlagged && (
                      <Flag className="h-3 w-3 fill-amber-500 text-amber-600" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setNavOpen(false);
                router.push(`/exam/${session.id}/review`);
              }}
            >
              Go to Full Review Screen
            </Button>
            <Button type="button" onClick={() => setNavOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Exit Confirmation Dialog */}
      <Dialog open={exitOpen} onOpenChange={setExitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden="true" />
              Leave Exam Screen?
            </DialogTitle>
            <DialogDescription>
              Leaving this screen does <strong>not</strong> pause or reset your exam timer. Your
              saved answers remain intact and you can resume from the Dashboard before{" "}
              {session.deadlineAt
                ? new Date(session.deadlineAt).toLocaleTimeString()
                : "the deadline"}
              .
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setExitOpen(false)}>
              Return to Exam
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await flushAllQueued();
                router.push("/dashboard");
              }}
            >
              Leave to Dashboard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Submit Confirmation Dialog */}
      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit Exam for Grading?</DialogTitle>
            <DialogDescription>
              Once submitted, answers become read-only and your results and full explanations
              will be unlocked.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800/60">
            <ul className="space-y-1">
              <li>
                Answered: <strong>{answeredCount}</strong> / {session.totalQuestions}
              </li>
              <li>
                Unanswered (scored incorrect): <strong>{unansweredCount}</strong>
              </li>
              <li>
                Marked for review: <strong>{flaggedCount}</strong>
              </li>
            </ul>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSubmitOpen(false)}>
              Continue Reviewing
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={submitting}
              onClick={() => void handleSubmit("user_submit")}
              data-testid="confirm-submit-button"
            >
              {submitting ? "Submitting..." : "Submit Exam"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
