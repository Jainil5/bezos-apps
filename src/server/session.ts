import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { localAuthService, SESSION_COOKIE_NAME } from "@/server/services/auth";
import type { OrganizationRow, UserRow } from "@/server/repositories/shared";

export type PublicUser = Omit<UserRow, "password_hash">;

export interface UserSession {
  user: PublicUser;
  organization: OrganizationRow | null;
  token: string;
}

export interface AppSession extends UserSession {
  organization: OrganizationRow;
}

/** Reads the session cookie and resolves it. Never throws. */
export async function getCurrentUserSession(): Promise<UserSession | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const resolved = localAuthService.resolveSession(token);
  if (!resolved) return null;
  return { user: resolved.user, organization: resolved.organization, token };
}

/** Session for pages that need a workspace to exist. */
export async function getCurrentSession(): Promise<AppSession | null> {
  const session = await getCurrentUserSession();
  if (!session || !session.organization) return null;
  return { ...session, organization: session.organization };
}

/** Redirects to the sign-in screen when there is no session. */
export async function requireSession(): Promise<UserSession> {
  const session = await getCurrentUserSession();
  if (!session) redirect("/login");
  return session;
}

/** Redirects to sign-in or to first-run setup when the workspace is missing. */
export async function requireOrganization(): Promise<AppSession> {
  const session = await requireSession();
  if (!session.organization) redirect("/setup");
  return { ...session, organization: session.organization };
}

export function isFirstRun(): boolean {
  return localAuthService.isFirstRun();
}
