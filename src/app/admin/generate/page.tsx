import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import { getRoleModelAssignments, getUsageSummary } from "@/server/ai/service";
import { getBankSummary } from "@/server/exam/service";
import { listGenerationJobs } from "@/server/jobs/generation-worker";
import {
  ADMIN_SESSION_COOKIE,
  getUnlockedMasterKeyByToken,
} from "@/server/secrets/session";
import { AppShell } from "@/components/layout/app-shell";
import { GenerateQuestionsClient } from "@/components/admin/generate-client";

export const dynamic = "force-dynamic";

export default async function AdminGeneratePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  const vaultUnlocked = Boolean(token && getUnlockedMasterKeyByToken(token));

  const [bank, roles, jobs, usage] = await Promise.all([
    getBankSummary(prisma),
    getRoleModelAssignments(prisma),
    listGenerationJobs(prisma),
    getUsageSummary(prisma),
  ]);

  return (
    <AppShell>
      <GenerateQuestionsClient
        vaultUnlocked={vaultUnlocked}
        bank={bank}
        roles={roles}
        initialJobs={jobs}
        initialUsage={usage}
      />
    </AppShell>
  );
}
