import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { getLearningAnalytics } from "@/server/study/service";

export const dynamic = "force-dynamic";

const UpdateTargetDateSchema = z.object({
  targetExamDate: z.string().nullable(),
});

export async function GET() {
  try {
    const analytics = await getLearningAnalytics(prisma);
    return NextResponse.json(analytics, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const { targetExamDate } = UpdateTargetDateSchema.parse(body);

    const parsedDate = targetExamDate ? new Date(targetExamDate) : null;
    await prisma.appConfig.upsert({
      where: { id: "default" },
      create: { id: "default", targetExamDate: parsedDate },
      update: { targetExamDate: parsedDate },
    });

    const analytics = await getLearningAnalytics(prisma);
    return NextResponse.json(analytics, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
