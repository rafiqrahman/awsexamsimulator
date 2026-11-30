import { NextResponse } from "next/server";
import {
  DOMAIN_IDS,
  DOMAIN_TASKS,
  DOMAINS,
  EXAM_GUIDE_METADATA,
  EXAM_PRESETS,
  FULL_EXAM_QUOTAS,
} from "@/lib/exam/blueprint";
import { ensureSqlitePragmas, prisma } from "@/server/db/client";
import { handleRouteError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSqlitePragmas(prisma);
    const activeBlueprint = await prisma.awsExamBlueprint.findFirst({
      where: { active: true },
      include: { tasks: { orderBy: { taskId: "asc" } } },
    });

    return NextResponse.json({
      guide: EXAM_GUIDE_METADATA,
      domains: DOMAIN_IDS.map((id) => DOMAINS[id]),
      fullExamQuotas: FULL_EXAM_QUOTAS,
      presets: Object.values(EXAM_PRESETS),
      tasks: activeBlueprint?.tasks.length
        ? activeBlueprint.tasks.map((t) => ({
            taskId: t.taskId,
            domainId: t.domainId,
            title: t.taskTitle,
            description: t.description,
            sourceUrl: t.sourceUrl,
          }))
        : DOMAIN_TASKS,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
