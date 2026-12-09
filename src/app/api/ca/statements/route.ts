import { resolveApiCaller } from "@/server/ca/api-auth";
import { ingestStatement } from "@/server/ca/services/ingest";
import { ParseError } from "@/server/ca/services/parser";
import { listStatements, type FirmRow } from "@/server/ca/repositories/ledger";
import { minorToMajorString } from "@/lib/money";

export const dynamic = "force-dynamic";

/**
 * POST /api/ca/statements — the write door for the parser backend.
 *
 * This is the boundary the whole product is designed around: the parser reads a bank
 * statement somewhere else and posts the contract here; CA Assist validates the balances,
 * categorises against the firm's chart of accounts and queues whatever it is not confident
 * about. Nothing in this route computes a category or a total.
 *
 * GET returns the statements a firm already has, so a parser can check what landed without
 * opening the app.
 *
 * Answers: 400 contract problem, 401 no credential, 403 tenant not reachable, 404 unknown
 * client or account, 413 payload too large, 503 the CA database is not ready.
 */

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const SOURCES = ["parser", "csv_import", "sample"] as const;

interface Envelope {
  clientId: string | null;
  accountId: string | null;
  source: (typeof SOURCES)[number];
  payload: unknown;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function error(code: string, message: string, status: number): Response {
  return json({ ok: false, code, error: message }, status);
}

function stringOf(body: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/**
 * Accepts both shapes a parser is likely to send: the contract at the top level with the
 * routing fields beside it, or the contract wrapped in {"statement": ...}.
 */
function readEnvelope(body: Record<string, unknown> | null): Envelope | null {
  if (!body) return null;
  const inner = body.statement && typeof body.statement === "object" && !Array.isArray(body.statement)
    ? (body.statement as Record<string, unknown>)
    : body;
  if (!Array.isArray(inner.transactions)) return null;
  const source = stringOf(body, "source")?.toLowerCase().replace(/-/g, "_");
  return {
    clientId: stringOf(body, "client_id", "clientId"),
    accountId: stringOf(body, "account_id", "accountId"),
    source: (SOURCES as readonly string[]).includes(source ?? "")
      ? (source as Envelope["source"])
      : "parser",
    payload: inner,
  };
}

async function readBody(request: Request): Promise<{ record: Record<string, unknown> } | { response: Response }> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return { response: error("too_large", `Payload is larger than ${Math.round(MAX_BODY_BYTES / 1024 / 1024)} MB`, 413) };
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType && !contentType.includes("json")) {
    return { response: error("unsupported_media_type", "This endpoint takes application/json — CSV files go through /ca/upload", 415) };
  }
  let text = "";
  try {
    text = await request.text();
  } catch {
    return { response: error("bad_request", "Could not read the request body", 400) };
  }
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return { response: error("too_large", `Payload is larger than ${Math.round(MAX_BODY_BYTES / 1024 / 1024)} MB`, 413) };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { response: error("bad_request", "Body must be a JSON object", 400) };
    }
    return { record: parsed as Record<string, unknown> };
  } catch {
    return { response: error("bad_request", "Body is not valid JSON", 400) };
  }
}

function statementView(firm: FirmRow, clientId: string | null, limit: number) {
  return listStatements(firm.id, { clientId, limit }).map((row) => ({
    statement_id: row.id,
    client_id: row.client_id,
    account_id: row.account_id,
    file_name: row.file_name,
    source: row.source,
    parser: row.parser_name ? `${row.parser_name} ${row.parser_version ?? ""}`.trim() : null,
    period: { start: row.period_start, end: row.period_end },
    /* Statements carry no currency column of their own; the firm's is what it was booked in. */
    opening_balance: minorToMajorString(row.opening_balance_minor, firm.currency),
    closing_balance: minorToMajorString(row.closing_balance_minor, firm.currency),
    transaction_count: row.transaction_count,
    parse_status: row.parse_status,
    validation_status: row.validation_status,
    created_at: row.created_at,
  }));
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveApiCaller(request);
  if ("failure" in auth) return error(auth.failure.code, auth.failure.message, auth.failure.status);

  const params = new URL(request.url).searchParams;
  const clientId = params.get("client_id")?.trim() || null;
  const limit = Math.min(500, Math.max(1, Number(params.get("limit") ?? 50) || 50));
  return json({ ok: true, firm_id: auth.caller.firm.id, statements: statementView(auth.caller.firm, clientId, limit) });
}

export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request);
  if ("response" in body) return body.response;

  const auth = await resolveApiCaller(request, body.record);
  if ("failure" in auth) return error(auth.failure.code, auth.failure.message, auth.failure.status);

  const envelope = readEnvelope(body.record);
  if (!envelope) {
    return error(
      "bad_request",
      'Expected the parser contract: a JSON object with a "transactions" array, optionally wrapped in {"statement": ...}',
      400,
    );
  }
  if (!envelope.clientId) {
    return error("bad_request", "client_id is required — every statement is filed against one client", 400);
  }

  const { firm, actorId } = auth.caller;
  try {
    const result = ingestStatement({
      firmId: firm.id,
      clientId: envelope.clientId,
      accountId: envelope.accountId,
      payload: envelope.payload,
      source: envelope.source,
      actorId,
    });
    const currency = result.validation.currency;
    return json(
      {
        ok: true,
        duplicate: Boolean(result.duplicateOf),
        statement_id: result.statementId,
        client_id: envelope.clientId,
        period: result.period,
        inserted: result.inserted,
        skipped_duplicates: result.skipped,
        validation: {
          status: result.validation.status,
          statement_is_complete: result.validation.status === "passed",
          drift: minorToMajorString(result.validation.driftMinor, currency),
          drift_minor: result.validation.driftMinor,
          lines: result.validation.lineCount,
          failed_checks: result.validation.checks.filter((check) => !check.passed).map((check) => check.code),
          issues: result.validation.issues.slice(0, 20).map((issue) => ({
            code: issue.code,
            severity: issue.severity,
            message: issue.message,
            source_line: issue.sourceLine ?? null,
          })),
        },
        categorisation: result.categorisation,
        review_queue: `/ca/review?clientId=${envelope.clientId}`,
      },
      result.duplicateOf ? 200 : 201,
    );
  } catch (ingestError) {
    if (ingestError instanceof ParseError) {
      /* A contract problem, a client from another firm, or an unknown account. */
      return error("bad_request", ingestError.message, /not found in this firm|belongs to a different client/.test(ingestError.message) ? 404 : 400);
    }
    const message = ingestError instanceof Error ? ingestError.message : String(ingestError);
    if (/no such table|unable to open|database is locked/i.test(message)) {
      return error("unavailable", `CA database is not ready: ${message}`, 503);
    }
    throw ingestError;
  }
}
