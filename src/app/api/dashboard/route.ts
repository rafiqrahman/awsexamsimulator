import { NextResponse } from "next/server";
import { EXAM_GUIDE_METADATA, FULL_EXAM_QUOTAS } from "@/lib/exam/blueprint";
import { prisma } from "@/server/db/client";
import { getBankSummary, listExamHistory } from "@/server/exam/service";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [bank, history] = await Promise.all([
      getBankSummary(prisma),
      listExamHistory(prisma),
    ]);

    const activeSessions = history.filter(
      (s) => s.status === "IN_PROGRESS" || s.status === "READY"
    );
    const completedSessions = history.filter(
      (s) => s.status === "SUBMITTED" || s.status === "TIMED_OUT"
    );

    return NextResponse.json(
      {
        guide: EXAM_GUIDE_METADATA,
        fullExamQuotas: FULL_EXAM_QUOTAS,
        bank,
        activeSessions,
        recentCompletedSessions: completedSessions.slice(0, 10),
        totalCompletedCount: completedSessions.length,
        serverNow: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
