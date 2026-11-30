import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { getExamSessionForLearner } from "@/server/exam/service";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const session = await getExamSessionForLearner(prisma, id);
    return NextResponse.json(session, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
