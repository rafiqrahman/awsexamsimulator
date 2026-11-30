import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { importQuestionBankJson } from "@/server/questions/service";

export const dynamic = "force-dynamic";

const ImportRequestSchema = z.object({
  commit: z.boolean().default(false),
  payload: z.unknown(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const parsed = ImportRequestSchema.parse(body);
    const report = await importQuestionBankJson(prisma, parsed.payload, {
      commit: parsed.commit,
    });
    return NextResponse.json(report, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
