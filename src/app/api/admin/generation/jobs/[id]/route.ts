import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  getGenerationJobDetail,
  processGenerationJob,
} from "@/server/jobs/generation-worker";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminUnlocked(request);
    const { id } = await context.params;
    const detail = await getGenerationJobDetail(prisma, id);
    return NextResponse.json(detail, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Resumes pending items on an interrupted or partial durable job.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOrigin(request);
    const { masterKey } = requireAdminUnlocked(request);
    const { id } = await context.params;
    const updated = await processGenerationJob(prisma, id, masterKey);
    return NextResponse.json(updated, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
