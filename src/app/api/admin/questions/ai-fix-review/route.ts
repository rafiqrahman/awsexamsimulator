import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { aiFixHumanReviewQueue } from "@/server/jobs/generation-worker";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { masterKey } = requireAdminUnlocked(request);
    let concurrency = 5;
    let reasoningEffort: "low" | "medium" | "high" = "medium";
    try {
      const body = await request.json();
      if (typeof body?.concurrency === "number") concurrency = body.concurrency;
      if (body?.reasoningEffort === "low" || body?.reasoningEffort === "medium" || body?.reasoningEffort === "high") {
        reasoningEffort = body.reasoningEffort;
      }
    } catch {
      // Optional JSON body
    }

    const result = await aiFixHumanReviewQueue(prisma, masterKey, {
      concurrency,
      reasoningEffort,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
