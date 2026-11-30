import { AppShell } from "@/components/layout/app-shell";
import { DataSettingsClient } from "@/components/admin/data-settings-client";

export const dynamic = "force-dynamic";

export default function DataSettingsPage() {
  return (
    <AppShell>
      <DataSettingsClient />
    </AppShell>
  );
}
