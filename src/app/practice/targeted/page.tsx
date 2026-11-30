import { prisma } from "@/server/db/client";
import { createStudySet } from "@/server/study/service";
import { AppShell } from "@/components/layout/app-shell";
import { StudyClient } from "@/components/study/study-client";

export const dynamic = "force-dynamic";

export default async function TargetedPracticePage() {
  const initial = await createStudySet(prisma, {
    domainId: "ALL",
    difficulty: "ALL",
    filter: "missed",
    count: 15,
    allowDemoDraftsFallback: true,
  });

  return (
    <AppShell>
      <StudyClient
        initialItems={initial.items}
        initialUsingDemo={initial.usingDemoDrafts}
        defaultFilter="missed"
        title="Targeted Practice & Error Review"
        subtitle="Drill missed questions, weak domains, and recurring architectural trade-offs."
      />
    </AppShell>
  );
}
