import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertValidProvider, testSelectedModel } from "@/server/ai/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

const TestModelSchema = z.object({
  modelId: z.string().min(1).max(200),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    assertSameOrigin(request);
    const { masterKey } = requireAdminUnlocked(request);
    const { provider: rawProvider } = await context.params;
    const provider = assertValidProvider(rawProvider);
    const body = await request.json();
    const { modelId } = TestModelSchema.parse(body);

    const result = await testSelectedModel(prisma, provider, modelId, masterKey);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
