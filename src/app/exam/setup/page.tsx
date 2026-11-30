import { prisma } from "@/server/db/client";
import { getBankSummary } from "@/server/exam/service";
import { AppShell } from "@/components/layout/app-shell";
import { ExamSetupClient } from "@/components/exam/exam-setup-client";

export const dynamic = "force-dynamic";

export default async function ExamSetupPage() {
  const bank = await getBankSummary(prisma);

  return (
    <AppShell>
      <ExamSetupClient initialBank={bank} />
    </AppShell>
  );
}
