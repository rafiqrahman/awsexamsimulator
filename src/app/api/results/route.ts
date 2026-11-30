import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { listExamHistory } from "@/server/exam/service";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const history = await listExamHistory(prisma);
    return NextResponse.json(
      { sessions: history },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
