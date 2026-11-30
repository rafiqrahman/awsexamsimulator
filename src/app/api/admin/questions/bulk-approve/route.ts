import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import { bulkApproveTechnicallyChecked } from "@/server/questions/service";

export const dynamic = "force-dynamic";

const BulkApproveSchema = z.object({
  rationale: z.string().min(3).max(1000).optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    let rationale: string | undefined;
    try {
      const body = await request.json();
      const parsed = BulkApproveSchema.parse(body);
      rationale = parsed.rationale;
    } catch {
      // Allow empty body with default rationale
    }

    const result = await bulkApproveTechnicallyChecked(prisma, rationale);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
