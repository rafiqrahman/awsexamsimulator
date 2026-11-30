import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import {
  assertValidProvider,
  deleteProviderCredential,
  getProviderCredentialStatus,
  saveProviderCredential,
} from "@/server/ai/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { getVaultStatus, requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

const SaveKeySchema = z.object({
  apiKey: z.string().min(8),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider: rawProvider } = await context.params;
    const provider = assertValidProvider(rawProvider);
    const vault = await getVaultStatus(prisma, request);
    const status = await getProviderCredentialStatus(prisma, provider, vault.unlocked);
    // NEVER returns plaintext secret!
    return NextResponse.json(status, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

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
    const { apiKey } = SaveKeySchema.parse(body);

    const status = await saveProviderCredential(prisma, provider, apiKey, masterKey);
    return NextResponse.json(status, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ provider: string }> }
) {
  try {
    assertSameOrigin(request);
    requireAdminUnlocked(request);
    const { provider: rawProvider } = await context.params;
    const provider = assertValidProvider(rawProvider);

    const status = await deleteProviderCredential(prisma, provider);
    return NextResponse.json(status, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
