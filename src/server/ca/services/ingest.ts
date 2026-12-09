import { caTransaction, getCaDb, type Db } from "@/server/ca/connection";
import {
  findStatementByHash,
  getAccount,
  getClient,
  hashStatement,
  insertAccount,
  insertStatement,
  insertTransaction,
  listCategories,
  maskAccountNumber,
  recordCaAudit,
  updateStatement,
  type AccountRow,
  type CategoryRow,
} from "@/server/ca/repositories/ledger";
import {
  ParseError,
  normaliseParsedStatement,
  parsedTransactionToRow,
  signedToMinor,
  type ParsedStatement,
} from "@/server/ca/services/parser";
import { validateAndPersist, type ValidationReport } from "@/server/ca/services/validation";
import { categorizeStatement, type CategorizeStats } from "@/server/ca/services/categorize";

/**
 * End-to-end ingest, which is what the parser backend will eventually call.
 *
 * Order matters: the statement row is written first so every transaction can point at
 * it, then the lines, then validation, then categorisation. A statement whose lines
 * cannot be written is rolled back — half a ledger is worse than no ledger.
 */

export interface IngestInput {
  firmId: string;
  clientId: string;
  /** Omit to let the statement header's bank + masked number choose, creating it if new. */
  accountId?: string | null;
  payload: unknown;
  source?: "parser" | "csv_import" | "sample";
  mimeType?: string | null;
  sizeBytes?: number;
  actorId?: string | null;
  db?: Db;
}

export interface IngestResult {
  statementId: string;
  inserted: number;
  skipped: number;
  validation: ValidationReport;
  categorisation: CategorizeStats;
  /** Set when this exact file was already ingested for the same account. */
  duplicateOf: string | null;
  period: { start: string; end: string };
}

/**
 * Which account a statement lands on. A known id is checked against the firm and the
 * client; no id means the header decides — bank plus masked number — and a client's first
 * statement from a bank creates the account rather than failing the upload.
 */
function resolveAccount(
  firmId: string,
  clientId: string,
  accountId: string | null | undefined,
  statement: ParsedStatement,
  db: Db,
): AccountRow {
  if (accountId) {
    const chosen = getAccount(firmId, accountId, db);
    if (!chosen) throw new ParseError("Account not found in this firm");
    if (chosen.client_id !== clientId) throw new ParseError("That account belongs to a different client");
    return chosen;
  }
  const resolved = ensureAccountForStatement(firmId, clientId, statement, null, db);
  const account = getAccount(firmId, resolved, db);
  if (!account) throw new ParseError("Account not found in this firm");
  return account;
}

export function statementBalancesMinor(statement: ParsedStatement): { opening: number; closing: number } {
  const currency = statement.currency ?? "INR";
  return {
    opening: signedToMinor(statement.opening_balance, currency),
    closing: signedToMinor(statement.closing_balance, currency),
  };
}

/**
 * The parser's own guess, resolved against this firm's chart of accounts. A hint that
 * matches nothing is dropped rather than filed under something close — the review queue is
 * where an unfamiliar narration belongs.
 */
function parserHint(
  categories: CategoryRow[],
  hint: string | undefined,
): { category_id: string; sub_category_id: string | null } | null {
  const needle = (hint ?? "").trim().toUpperCase();
  if (!needle) return null;
  const active = categories.filter((row) => row.is_active === 1);
  const parents = active.filter((row) => !row.parent_id);
  const child = active.find((row) => row.parent_id && row.name.toUpperCase() === needle);
  if (child) {
    const parent = parents.find((row) => row.id === child.parent_id);
    return { category_id: parent?.id ?? child.id, sub_category_id: parent ? child.id : null };
  }
  const exact = parents.find((row) => row.name.toUpperCase() === needle);
  if (exact) return { category_id: exact.id, sub_category_id: null };
  const loose = parents.find((row) => {
    const name = row.name.toUpperCase();
    return needle.includes(name) || name.includes(needle);
  });
  return loose ? { category_id: loose.id, sub_category_id: null } : null;
}

export function ingestStatement(input: IngestInput): IngestResult {
  const db = input.db ?? getCaDb();
  const statement = normaliseParsedStatement(input.payload);
  const client = getClient(input.firmId, input.clientId, db);
  if (!client) throw new ParseError("Client not found in this firm");
  const account = resolveAccount(input.firmId, input.clientId, input.accountId, statement, db);

  const currency = statement.currency ?? "INR";
  const { opening, closing } = statementBalancesMinor(statement);
  const fileHash = hashStatement(
    `${account.id}|${statement.period_start}|${statement.period_end}|${statement.transactions
      .map((row) => `${row.posted_on}:${row.narration}:${row.amount ?? `${row.debit ?? 0}/${row.credit ?? 0}`}`)
      .join("|")}`,
  );

  const existing = findStatementByHash(account.id, fileHash, db);
  if (existing) {
    /* Re-uploading the same file is a no-op, not a second copy of the ledger. */
    const validation = validateAndPersist(input.firmId, existing.id, { currency, actorId: input.actorId, db });
    return {
      statementId: existing.id,
      inserted: 0,
      skipped: validation.lineCount,
      validation,
      categorisation: { total: validation.lineCount, auto: 0, pending: 0, transfers: 0, flagged: 0, bySource: { client_rule: 0, firm_rule: 0, parser: 0, manual: 0, unset: 0 } },
      duplicateOf: existing.id,
      period: { start: statement.period_start, end: statement.period_end },
    };
  }

  let statementId = "";
  let inserted = 0;
  let skipped = 0;
  const chart = listCategories(input.firmId, db);
  caTransaction(() => {
    const row = insertStatement(
      input.firmId,
      {
        clientId: input.clientId,
        accountId: account.id,
        fileName: statement.file_name ?? `${account.bank_name} ${statement.period_start}.csv`,
        fileHash,
        mimeType: input.mimeType ?? (input.source === "csv_import" ? "text/csv" : "application/json"),
        sizeBytes: input.sizeBytes ?? 0,
        source: input.source ?? "parser",
        parserName: statement.parser_name ?? null,
        parserVersion: statement.parser_version ?? null,
        periodStart: statement.period_start,
        periodEnd: statement.period_end,
        openingBalanceMinor: opening,
        closingBalanceMinor: closing,
      },
      db,
    );
    statementId = row.id;

    const seenKeys = new Set<string>();
    statement.transactions.forEach((transaction, index) => {
      const payload = parsedTransactionToRow(statement, transaction, index, {
        accountId: account.id,
        clientId: input.clientId,
      });
      payload.statement_id = row.id;
      const hint = parserHint(chart, transaction.category_hint);
      if (hint) {
        payload.category_id = hint.category_id;
        payload.sub_category_id = hint.sub_category_id;
        payload.categorised_by = "parser";
      }
      if (seenKeys.has(payload.dedupeKey ?? "")) {
        skipped += 1;
        return;
      }
      seenKeys.add(payload.dedupeKey ?? "");
      insertTransaction(input.firmId, payload, db);
      inserted += 1;
    });

    updateStatement(input.firmId, row.id, { transaction_count: inserted, parse_status: "parsed" }, db);
  }, db);

  const validation = validateAndPersist(input.firmId, statementId, { currency, actorId: input.actorId, db });
  const categorisation = categorizeStatement(input.firmId, statementId, db);
  recordCaAudit(
    input.firmId,
    {
      actorId: input.actorId ?? null,
      action: "statement.ingested",
      entityType: "statement",
      entityId: statementId,
      metadata: {
        client: client.name,
        account: `${account.bank_name} ****${account.account_masked ?? ""}`,
        source: input.source ?? "parser",
        inserted,
        skipped,
        validation: validation.status,
        drift_minor: validation.driftMinor,
      },
    },
    db,
  );
  return {
    statementId,
    inserted,
    skipped,
    validation,
    categorisation,
    duplicateOf: null,
    period: { start: statement.period_start, end: statement.period_end },
  };
}

/**
 * Creates an account from a parsed statement header, masking the number on the way in.
 * The raw account number never reaches the database.
 */
export function ensureAccountForStatement(
  firmId: string,
  clientId: string,
  statement: ParsedStatement,
  existingAccountId?: string | null,
  db: Db = getCaDb(),
): string {
  if (existingAccountId) {
    const account = getAccount(firmId, existingAccountId, db);
    if (!account) throw new ParseError("Account not found in this firm");
    return account.id;
  }
  const masked = maskAccountNumber(statement.account_number ?? statement.account_masked);
  const match = db
    .prepare(
      `SELECT id FROM accounts WHERE firm_id = ? AND client_id = ? AND bank_name = ?
       AND (account_masked IS ? OR account_masked = ?) AND status = 'active'`,
    )
    .get(firmId, clientId, statement.bank_name, masked, masked) as { id: string } | undefined;
  if (match) return match.id;
  return insertAccount(
    firmId,
    {
      clientId,
      bankName: statement.bank_name,
      accountMasked: masked,
      accountType: statement.account_type ?? "current",
      ifsc: statement.ifsc ?? null,
      currency: statement.currency ?? "INR",
    },
    db,
  ).id;
}
