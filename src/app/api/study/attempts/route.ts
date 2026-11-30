import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  submitStudyAttempt,
  SubmitStudyAttemptSchema,
} from "@/server/study/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = SubmitStudyAttemptSchema.parse(body);
    const feedback = await submitStudyAttempt(prisma, parsed);
    return NextResponse.json(feedback, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
