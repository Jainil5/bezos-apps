import { timingSafeEqual } from "node:crypto";
import { getCurrentSession } from "@/server/session";
import { caFirmForSession } from "@/server/ca/context";
import { getFirmById, getFirmByOrganization, type FirmRow } from "@/server/ca/repositories/ledger";

/**
 * Authentication shared by the /api/ca routes.
 *
 * Two kinds of caller reach these routes and they are not the same:
 *   - the app itself, which presents the suite session cookie, and
 *   - the parser/agent backend, which presents the BEZOS_CA_INGEST_TOKEN secret and has to
 *     name the tenant it is writing for, because a shared secret cannot be allowed to
 *     pick a firm by guessing.
 *
 * The secret is compared in constant time. When it is not configured, machine calls simply
 * do not exist and every route is session-only — fail closed rather than accept an empty
 * token.
 */

export const CA_TOKEN_ENV = "BEZOS_CA_INGEST_TOKEN";

export interface ApiCaller {
  firm: FirmRow;
  /** The suite user, for the audit trail. Null for a machine call. */
  actorId: string | null;
}

export interface ApiAuthFailure {
  status: number;
  code: string;
  message: string;
}

export type ApiAuthResult = { caller: ApiCaller } | { failure: ApiAuthFailure };

function secretMatches(provided: string | null): boolean {
  const expected = process.env[CA_TOKEN_ENV]?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function providedToken(request: Request): string | null {
  const header = request.headers.get("x-ca-ingest-token")?.trim();
  if (header) return header;
  const bearer = (request.headers.get("authorization") ?? "").trim().match(/^Bearer\s+(.+)$/i);
  return bearer?.[1]?.trim() || null;
}

/** Tenant named by a machine caller, in query params or the body. */
export function callerTenantIds(params: URLSearchParams, body?: Record<string, unknown>): { firmId: string | null; organizationId: string | null } {
  const field = (key: string): string | null => {
    const fromBody = body?.[key];
    if (typeof fromBody === "string" && fromBody.trim()) return fromBody.trim();
    const fromQuery = params.get(key);
    return fromQuery?.trim() || null;
  };
  return { firmId: field("firm_id"), organizationId: field("organization_id") };
}

export async function resolveApiCaller(request: Request, body?: Record<string, unknown>): Promise<ApiAuthResult> {
  const params = new URL(request.url).searchParams;
  if (secretMatches(providedToken(request))) {
    const ids = callerTenantIds(params, body);
    if (ids.firmId) {
      const firm = getFirmById(ids.firmId);
      if (firm) return { caller: { firm, actorId: null } };
      return { failure: { status: 403, code: "forbidden", message: "firm_id does not match any firm" } };
    }
    if (ids.organizationId) {
      const firm = getFirmByOrganization(ids.organizationId);
      if (firm) return { caller: { firm, actorId: null } };
      return {
        failure: {
          status: 403,
          code: "forbidden",
          message: "organization_id does not match any firm — open /ca once as that user to provision it",
        },
      };
    }
    return {
      failure: {
        status: 403,
        code: "forbidden",
        message: "A token call must name its tenant with firm_id or organization_id",
      },
    };
  }

  const session = await getCurrentSession();
  if (!session) {
    return {
      failure: {
        status: 401,
        code: "unauthorized",
        message: `Sign in, or send x-ca-ingest-token with the ${CA_TOKEN_ENV} secret`,
      },
    };
  }
  return { caller: { firm: caFirmForSession(session), actorId: session.user.id } };
}
