import { cookies } from "next/headers";
import { prisma } from "@/server/db/client";
import { getAllProvidersOverview } from "@/server/ai/service";
import {
  ADMIN_SESSION_COOKIE,
  getUnlockedMasterKeyByToken,
  getVaultStatus,
} from "@/server/secrets/session";
import { AppShell } from "@/components/layout/app-shell";
import { ProvidersSettingsClient } from "@/components/admin/providers-settings-client";

export const dynamic = "force-dynamic";

export default async function ProviderSettingsPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value ?? null;
  const vault = await getVaultStatus(prisma);
  const unlocked = Boolean(token && getUnlockedMasterKeyByToken(token));

  const overview = await getAllProvidersOverview(prisma, unlocked);

  return (
    <AppShell>
      <ProvidersSettingsClient
        initialVault={{ initialized: vault.initialized, unlocked }}
        initialProviders={overview.providers}
        initialModels={overview.modelsByProvider as never}
        initialRoles={overview.roles}
      />
    </AppShell>
  );
}
