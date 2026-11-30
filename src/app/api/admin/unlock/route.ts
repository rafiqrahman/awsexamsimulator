import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  attachAdminUnlockCookie,
  clearAdminUnlockCookie,
  getVaultStatus,
  resetVaultCredentialsOnly,
  unlockAdminVault,
} from "@/server/secrets/session";

export const dynamic = "force-dynamic";

const UnlockSchema = z.object({
  passphrase: z.string().min(1),
});

export async function GET(request: Request) {
  try {
    const status = await getVaultStatus(prisma, request);
    return NextResponse.json(status, {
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
    const { passphrase } = UnlockSchema.parse(body);

    const { token, initializedNow } = await unlockAdminVault(prisma, passphrase);
    const response = NextResponse.json(
      {
        unlocked: true,
        initializedNow,
        message: initializedNow
          ? "Master passphrase initialized and vault unlocked."
          : "Vault unlocked.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );

    return attachAdminUnlockCookie(response, token, request);
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Recovery reset: clears encrypted credentials and VaultConfig ONLY (preserves question bank & exam history).
 */
export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await resetVaultCredentialsOnly(prisma);
    const response = NextResponse.json(
      {
        reset: true,
        unlocked: false,
        initialized: false,
        message:
          "Encrypted API credentials cleared. Your question bank and exam history are untouched.",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    return clearAdminUnlockCookie(response);
  } catch (err) {
    return handleRouteError(err);
  }
}
