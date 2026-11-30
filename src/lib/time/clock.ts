/**
 * Deadline and clock-skew utilities for resilient exam countdowns.
 * Browser computes remaining time from authoritative server UTC deadline rather than ticking down.
 */

export function computeClockOffsetMs(
  serverNowIso: string,
  clientNowMs: number = Date.now()
): number {
  const serverMs = Date.parse(serverNowIso);
  if (Number.isNaN(serverMs)) return 0;
  return serverMs - clientNowMs;
}

export function computeRemainingMs(
  deadlineAtIso: string,
  clientNowMs: number = Date.now(),
  clockOffsetMs: number = 0
): number {
  const deadlineMs = Date.parse(deadlineAtIso);
  if (Number.isNaN(deadlineMs)) return 0;
  const correctedNow = clientNowMs + clockOffsetMs;
  return Math.max(0, deadlineMs - correctedNow);
}

export function isDeadlineExpired(
  deadlineAt: Date | string,
  serverNow: Date = new Date()
): boolean {
  const deadlineMs =
    typeof deadlineAt === "string" ? Date.parse(deadlineAt) : deadlineAt.getTime();
  return serverNow.getTime() >= deadlineMs;
}

export function formatDurationHMS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  return [hours, minutes, seconds]
    .map((unit) => String(unit).padStart(2, "0"))
    .join(":");
}

export function formatMinutesSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/**
 * Deterministic UTC date/time formatting (hydration-safe across Node SSR and browser locales).
 */
export function formatUtcDate(iso: string): string {
  return iso.slice(0, 10);
}

export function formatUtcDateTime(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

