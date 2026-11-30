import { prisma } from "@/server/db/client";
import { listSources } from "@/server/questions/service";
import { AppShell } from "@/components/layout/app-shell";
import { SourcesAdminClient } from "@/components/admin/sources-admin-client";

export const dynamic = "force-dynamic";

export default async function AdminSourcesPage() {
  const sources = await listSources(prisma);
  return (
    <AppShell>
      <SourcesAdminClient initialSources={sources} />
    </AppShell>
  );
}
