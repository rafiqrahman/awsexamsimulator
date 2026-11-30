import { prisma } from "@/server/db/client";
import { listAdminQuestions } from "@/server/questions/service";
import { AppShell } from "@/components/layout/app-shell";
import { QuestionsAdminClient } from "@/components/admin/questions-admin-client";

export const dynamic = "force-dynamic";

export default async function AdminQuestionsPage() {
  const data = await listAdminQuestions(prisma, { limit: 100 });
  return (
    <AppShell>
      <QuestionsAdminClient initialItems={data.items} initialTotal={data.total} />
    </AppShell>
  );
}
