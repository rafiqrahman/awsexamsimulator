import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { rejectQuestionVersion } from "@/server/questions/service";

export const dynamic = "force-dynamic";

const RejectSchema = z.object({
  versionId: z.string().optional(),
  reason: z.string().min(3, "Rejection reason is required.").max(1000),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(request);
    const { id } = await context.params;
    const body = await request.json();
    const parsed = RejectSchema.parse(body);
    const detail = await rejectQuestionVersion(prisma, id, parsed);
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
