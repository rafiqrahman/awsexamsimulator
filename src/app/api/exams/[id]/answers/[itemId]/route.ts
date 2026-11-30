import { NextResponse } from "next/server";
import { SaveAnswerRequestSchema } from "@/lib/schemas/exam";
import { prisma } from "@/server/db/client";
import { saveExamAnswer } from "@/server/exam/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  try {
    assertSameOrigin(request);
    const { id, itemId } = await context.params;
    const body = await request.json();
    const parsed = SaveAnswerRequestSchema.parse(body);

    const saved = await saveExamAnswer(prisma, id, itemId, parsed);
    return NextResponse.json(saved, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
