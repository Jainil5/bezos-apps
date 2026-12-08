import type { ReactNode } from "react";
import { requireOrganization } from "@/server/session";
import { AppShell } from "@/components/shell";

export const dynamic = "force-dynamic";

export default async function SuiteLayout({ children }: { children: ReactNode }) {
  const session = await requireOrganization();
  return <AppShell session={session}>{children}</AppShell>;
}
