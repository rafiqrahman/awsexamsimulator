import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { getExamResults } from "@/server/exam/service";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const result = await getExamResults(prisma, id);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
