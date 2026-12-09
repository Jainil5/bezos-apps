import { minorToMajorString } from "@/lib/money";
import { getCaDb, type Db } from "@/server/ca/connection";
import {
  countTransactions,
  getCaFirmCurrency,
  listAccounts,
  listCategories,
  listClients,
  listTransactions,
} from "@/server/ca/repositories/ledger";
import type { TransactionFilters } from "@/server/ca/repositories/ledger";
import { toCsv } from "@/server/services/csv";

/**
 * Ledger export.
 *
 * The CSV is the client-facing deliverable and also the honesty check: it contains the
 * same rows, the same categories and the same source references the UI shows, so a total
 * in the file can be tied back to a statement page.
 */

export const CA_EXPORT_HEADERS = [
  "posted_on",
  "value_on",
  "client",
  "bank",
  "account",
  "direction",
  "narration",
  "reference",
  "merchant",
  "debit",
  "credit",
  "running_balance",
  "category",
  "sub_category",
  "confidence_pct",
  "review_status",
  "categorised_by",
  "transfer",
  "source_page",
  "source_line",
];

export interface LedgerExport {
  csv: string;
  rowCount: number;
  truncated: boolean;
}

export function buildLedgerCsv(
  firmId: string,
  filters: TransactionFilters = {},
  maxRows = 20_000,
  db: Db = getCaDb(),
): LedgerExport {
  const clients = new Map(listClients(firmId, {}, db).map((row) => [row.id, row.name]));
  const accounts = new Map(listAccounts(firmId, null, db).map((row) => [row.id, row]));
  const categories = new Map(listCategories(firmId, db).map((row) => [row.id, row.name]));
  const currency = getCaFirmCurrency(firmId, db);
  const total = countTransactions(firmId, filters, db);
  const rows = listTransactions(
    firmId,
    { ...filters, sort: "date_asc", limit: Math.min(maxRows, total), offset: 0 },
    db,
  );

  const body = rows.map((row) => [
    row.posted_on,
    row.value_on ?? "",
    clients.get(row.client_id) ?? "",
    accounts.get(row.account_id)?.bank_name ?? "",
    accounts.get(row.account_id)?.account_masked ?? "",
    row.direction,
    row.narration,
    row.reference ?? "",
    row.merchant ?? "",
    row.debit_minor ? minorToMajorString(row.debit_minor, currency) : "",
    row.credit_minor ? minorToMajorString(row.credit_minor, currency) : "",
    row.balance_minor === null ? "" : minorToMajorString(row.balance_minor, currency),
    row.category_id ? categories.get(row.category_id) ?? "" : "",
    row.sub_category_id ? categories.get(row.sub_category_id) ?? "" : "",
    row.confidence_bps === null ? "" : (row.confidence_bps / 100).toFixed(0),
    row.review_status,
    row.categorised_by,
    row.is_transfer ? "yes" : "",
    row.source_page ?? "",
    row.source_line ?? "",
  ]);

  return { csv: toCsv([CA_EXPORT_HEADERS, ...body]), rowCount: body.length, truncated: total > body.length };
}

export function exportFileName(firmId: string, scope: { clientId?: string | null }): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `ca-assist-ledger-${firmId.slice(-6)}${scope.clientId ? `-${scope.clientId.slice(-6)}` : ""}-${stamp}.csv`;
}
