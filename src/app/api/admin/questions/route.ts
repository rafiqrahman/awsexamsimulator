import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  CreateQuestionInputSchema,
  createQuestionDraft,
  listAdminQuestions,
} from "@/server/questions/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await listAdminQuestions(prisma, {
      status: searchParams.get("status") ?? undefined,
      domainId: searchParams.get("domainId") ?? undefined,
      taskId: searchParams.get("taskId") ?? undefined,
      difficulty: searchParams.get("difficulty") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      includeTestFixtures: searchParams.get("includeTestFixtures") === "true",
      limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : 50,
      offset: searchParams.get("offset") ? Number(searchParams.get("offset")) : 0,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = CreateQuestionInputSchema.parse(body);
    const detail = await createQuestionDraft(prisma, parsed);

    return NextResponse.json(detail, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
