import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertValidProvider, getCachedModels } from "@/server/ai/service";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = assertValidProvider(rawProvider);
    const cached = await getCachedModels(prisma, provider);
    return NextResponse.json(cached, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
