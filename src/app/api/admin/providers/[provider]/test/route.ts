import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertValidProvider, testProviderCredential } from "@/server/ai/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    assertSameOrigin(request);
    const { masterKey } = requireAdminUnlocked(request);
    const { provider: rawProvider } = await context.params;
    const provider = assertValidProvider(rawProvider);

    const result = await testProviderCredential(prisma, provider, masterKey);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
