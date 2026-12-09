import { requireOrganization, type AppSession } from "@/server/session";
import { ensureFirmForOrganization } from "@/server/ca/services/firm";
import { getFirmUser, type FirmRow, type FirmUserRow } from "@/server/ca/repositories/ledger";

/**
 * One place resolves "who is asking and which firm owns the answer".
 *
 * Pages and server actions both call this, so a CA Assist screen can never accidentally
 * read the suite database or another firm's ledger. The local build reuses the suite
 * sign-in (firms.external_organization_id maps to the workspace); a hosted deployment
 * would resolve the firm from the auth token instead.
 */
export interface CaContext {
  session: AppSession;
  firm: FirmRow;
  actor: FirmUserRow | null;
}

export async function requireCaContext(): Promise<CaContext> {
  const session = await requireOrganization();
  const firm = ensureFirmForOrganization({
    organizationId: session.organization.id,
    organizationName: session.organization.name,
    currency: session.organization.currency,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.display_name,
    },
  });
  return { session, firm, actor: getFirmUser(firm.id, session.user.email) ?? null };
}

/** Route-handler variant: resolves the same firm without redirecting an unauthenticated call. */
export function caFirmForSession(session: AppSession): FirmRow {
  return ensureFirmForOrganization({
    organizationId: session.organization.id,
    organizationName: session.organization.name,
    currency: session.organization.currency,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.display_name,
    },
  });
}

/** Reads a firm-scoped id from a search param without trusting it. */
export function scopeClientId(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !/^clt_[A-Za-z0-9_-]{4,}$/.test(raw)) return null;
  return raw;
}

export function scopeId(value: string | string[] | undefined, prefix: string): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !new RegExp(`^${prefix}_[A-Za-z0-9_-]{4,}$`).test(raw)) return null;
  return raw;
}
