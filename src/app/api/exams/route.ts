import { NextResponse } from "next/server";
import { CreateExamRequestSchema } from "@/lib/schemas/exam";
import { prisma } from "@/server/db/client";
import { createExamSession } from "@/server/exam/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = CreateExamRequestSchema.parse(body);

    const session = await createExamSession(prisma, {
      mode: parsed.mode,
      seed: parsed.seed,
      allowRepeats: parsed.allowRepeats,
      useTestFixtures: parsed.useTestFixtures,
    });

    return NextResponse.json(session, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
