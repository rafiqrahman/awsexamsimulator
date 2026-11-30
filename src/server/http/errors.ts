import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { ApiErrorEnvelope } from "@/lib/schemas/exam";

export class AppHttpError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;
  public readonly retryable: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    retryable = false
  ) {
    super(message);
    this.name = "AppHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
  retryable = false
): NextResponse<ApiErrorEnvelope> {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        retryable,
      },
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}

export function handleRouteError(err: unknown): NextResponse<ApiErrorEnvelope> {
  if (err instanceof AppHttpError) {
    return jsonError(err.status, err.code, err.message, err.details, err.retryable);
  }
  if (err instanceof ZodError) {
    return jsonError(
      400,
      "VALIDATION_ERROR",
      "Request validation failed.",
      { issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
      false
    );
  }
  console.error("[API_ERROR]", err instanceof Error ? err.message : "Unknown error");
  return jsonError(500, "INTERNAL_ERROR", "An unexpected server error occurred.", undefined, true);
}

/**
 * Basic same-origin check for local mutation endpoints (Spec §7.4 & §11.4).
 * Rejects cross-origin browser requests while allowing loopback and non-browser API tests.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;

  const host = request.headers.get("host");
  if (!host) return;

  try {
    const originUrl = new URL(origin);
    const allowedHosts = new Set([
      host,
      host.replace("127.0.0.1", "localhost"),
      host.replace("localhost", "127.0.0.1"),
    ]);
    if (!allowedHosts.has(originUrl.host)) {
      throw new AppHttpError(
        403,
        "FORBIDDEN_ORIGIN",
        "Cross-origin mutation requests are blocked.",
        { origin },
        false
      );
    }
  } catch (err) {
    if (err instanceof AppHttpError) throw err;
    throw new AppHttpError(403, "FORBIDDEN_ORIGIN", "Invalid request origin.", undefined, false);
  }
}
