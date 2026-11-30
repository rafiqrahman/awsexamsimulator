import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import {
  createSanitizedBackup,
  restoreSanitizedBackup,
} from "@/server/backup/service";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const bundle = await createSanitizedBackup(prisma);
    return NextResponse.json(bundle, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="saa-c03-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await request.json();
    const summary = await restoreSanitizedBackup(prisma, body);
    return NextResponse.json(
      { ok: true, ...summary },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
