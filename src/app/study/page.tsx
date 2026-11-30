import { prisma } from "@/server/db/client";
import { createStudySet } from "@/server/study/service";
import { AppShell } from "@/components/layout/app-shell";
import { StudyClient } from "@/components/study/study-client";

export const dynamic = "force-dynamic";

export default async function StudyPage() {
  const initial = await createStudySet(prisma, {
    domainId: "ALL",
    difficulty: "ALL",
    filter: "all",
    count: 15,
    allowDemoDraftsFallback: true,
  });

  return (
    <AppShell>
      <StudyClient
        initialItems={initial.items}
        initialUsingDemo={initial.usingDemoDrafts}
      />
    </AppShell>
  );
}
