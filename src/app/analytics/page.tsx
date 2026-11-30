import { prisma } from "@/server/db/client";
import { getLearningAnalytics } from "@/server/study/service";
import { AppShell } from "@/components/layout/app-shell";
import { AnalyticsClient } from "@/components/analytics/analytics-client";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const analytics = await getLearningAnalytics(prisma);
  return (
    <AppShell>
      <AnalyticsClient initialData={analytics} />
    </AppShell>
  );
}
