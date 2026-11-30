import { NextResponse } from "next/server";
import { SubmitExamRequestSchema } from "@/lib/schemas/exam";
import { prisma } from "@/server/db/client";
import { finalizeExamSession } from "@/server/exam/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    let reason: "user_submit" | "timeout" = "user_submit";
    try {
      const body = await request.json();
      const parsed = SubmitExamRequestSchema.parse(body);
      reason = parsed.reason;
    } catch {
      // Allow empty POST body defaulting to user_submit
    }

    const result = await finalizeExamSession(prisma, id, reason);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
