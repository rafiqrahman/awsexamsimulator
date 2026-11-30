import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { startExamSession } from "@/server/exam/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const session = await startExamSession(prisma, id);
    return NextResponse.json(session, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
