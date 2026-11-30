import { prisma } from "@/server/db/client";
import { createStudySet } from "@/server/study/service";
import { AppShell } from "@/components/layout/app-shell";
import { GuidedReasoningClient } from "@/components/study/guided-reasoning-client";

export const dynamic = "force-dynamic";

export default async function GuidedReasoningPage() {
  const set = await createStudySet(prisma, {
    domainId: "ALL",
    difficulty: "ALL",
    filter: "all",
    count: 10,
    allowDemoDraftsFallback: true,
  });

  return (
    <AppShell>
      <GuidedReasoningClient items={set.items} usingDemo={set.usingDemoDrafts} />
    </AppShell>
  );
}
