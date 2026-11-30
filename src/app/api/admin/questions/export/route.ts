import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { handleRouteError } from "@/server/http/errors";
import { exportShareableBank } from "@/server/questions/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const approvedOnly = searchParams.get("approvedOnly") !== "false";
    const bundle = await exportShareableBank(prisma, { approvedOnly });

    return NextResponse.json(bundle, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="saa-c03-bank-${approvedOnly ? "approved" : "all"}.json"`,
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
