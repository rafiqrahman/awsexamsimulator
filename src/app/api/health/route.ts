import { NextResponse } from "next/server";
import { EXAM_GUIDE_METADATA } from "@/lib/exam/blueprint";
import { ensureSqlitePragmas, prisma } from "@/server/db/client";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSqlitePragmas(prisma);
    await prisma.$queryRawUnsafe("SELECT 1");

    const config = await prisma.appConfig.findUnique({ where: { id: "default" } });

    return NextResponse.json(
      {
        status: "ok",
        database: "connected",
        examCode: config?.examCode ?? EXAM_GUIDE_METADATA.examCode,
        guideRevision: config?.guideRevision ?? EXAM_GUIDE_METADATA.guideRevision,
        schemaVersion: config?.schemaVersion ?? "1.0.0",
        serverNow: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
