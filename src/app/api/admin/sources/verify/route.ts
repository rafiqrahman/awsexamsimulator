import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { verifyQuestionVersionEvidences } from "@/server/ai/review/reference-checker";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  questionVersionId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const { questionVersionId } = VerifySchema.parse(body);
    const results = await verifyQuestionVersionEvidences(prisma, questionVersionId);
    return NextResponse.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
