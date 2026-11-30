import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { assertSameOrigin, handleRouteError } from "@/server/http/errors";
import {
  clearGenerationJobs,
  enqueueGenerationJob,
  EnqueueGenerationJobSchema,
  listGenerationJobs,
  processGenerationJob,
} from "@/server/jobs/generation-worker";
import { requireAdminUnlocked } from "@/server/secrets/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    requireAdminUnlocked(request);
    const jobs = await listGenerationJobs(prisma);
    return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const { masterKey } = requireAdminUnlocked(request);
    const body = await request.json();
    const runSync = body?.runSync === true;
    const parsed = EnqueueGenerationJobSchema.parse(body);

    const job = await enqueueGenerationJob(prisma, parsed);

    if (runSync) {
      const completed = await processGenerationJob(prisma, job.id, masterKey);
      return NextResponse.json(completed ?? job, {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      });
    }

    // Fire-and-forget durable local worker (copy key slice so locking won't corrupt active run)
    const keyCopy = Buffer.from(masterKey);
    void processGenerationJob(prisma, job.id, keyCopy)
      .catch(() => {
        // Error is already persisted on the job row by processGenerationJob
      })
      .finally(() => {
        keyCopy.fill(0);
      });

    return NextResponse.json(job, {
      status: 202,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    requireAdminUnlocked(request);
    const result = await clearGenerationJobs(prisma);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleRouteError(err);
  }
}
