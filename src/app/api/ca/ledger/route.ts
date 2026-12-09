import { resolveApiCaller } from "@/server/ca/api-auth";
import { buildLedgerCsv, exportFileName } from "@/server/ca/services/export";
import type { TransactionFilters } from "@/server/ca/repositories/ledger";
import { csvResponse } from "@/server/services/csv";
import { parseMoneyToMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

/**
 * GET /api/ca/ledger — the filtered ledger as CSV.
 *
 * The download button on /ca/transactions points here so the file and the screen run the
 * same query builder. Columns include category, confidence, review status and the
 * statement page/line each row came from, which is what makes the export auditable.
 */
export async function GET(request: Request): Promise<Response> {
  const auth = await resolveApiCaller(request);
  if ("failure" in auth) {
    return new Response(auth.failure.message, { status: auth.failure.status });
  }
  const firm = auth.caller.firm;

  const url = new URL(request.url);
  const value = (key: string): string | null => url.searchParams.get(key)?.trim() || null;
  const filters: TransactionFilters = {
    clientId: value("clientId"),
    accountId: value("accountId"),
    statementId: value("statementId"),
    categoryId: value("categoryId"),
    reviewStatus: value("reviewStatus"),
    direction: value("direction"),
    from: value("from"),
    to: value("to"),
    search: value("search"),
    minDebitMinor: value("minDebit") ? parseMoneyToMinor(value("minDebit")!, firm.currency) : null,
  };
  const maxRows = Math.min(50_000, Number(value("maxRows") ?? 20_000) || 20_000);
  const { csv, rowCount, truncated } = buildLedgerCsv(firm.id, filters, maxRows);

  return csvResponse(csv, exportFileName(firm.id, { clientId: filters.clientId }), {
    "x-row-count": String(rowCount),
    "x-truncated": truncated ? "true" : "false",
  });
}
