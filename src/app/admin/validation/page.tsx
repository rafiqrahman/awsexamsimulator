import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import { listAdminQuestions } from "@/server/questions/service";
import {
  ADMIN_SESSION_COOKIE,
  getUnlockedMasterKeyByToken,
} from "@/server/secrets/session";
import { AppShell } from "@/components/layout/app-shell";
import { ValidationQueueClient } from "@/components/admin/validation-queue-client";

export const dynamic = "force-dynamic";

const REVIEW_QUEUE_STATUSES = new Set([
  "DRAFT",
  "SCHEMA_VALID",
  "TECHNICALLY_CHECKED",
  "HUMAN_REVIEW",
]);

export default async function AdminValidationQueuePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  const vaultUnlocked = Boolean(token && getUnlockedMasterKeyByToken(token));

  const all = await listAdminQuestions(prisma, { limit: 200 });
  const pending = all.items.filter((item) => REVIEW_QUEUE_STATUSES.has(item.status));

  return (
    <AppShell>
      <ValidationQueueClient initialItems={pending} vaultUnlocked={vaultUnlocked} />
    </AppShell>
  );
}
