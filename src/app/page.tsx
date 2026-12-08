import { redirect } from "next/navigation";
import { getCurrentUserSession } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCurrentUserSession();
  if (!session) redirect("/login");
  if (!session.organization) redirect("/setup");
  redirect("/dashboard");
}
