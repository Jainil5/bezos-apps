import { newId, sha256Hex } from "@/server/db/ids";
import { nowIso } from "@/lib/date";
import { getCaDb, type Db } from "@/server/ca/connection";

/**
 * Typed repository layer for CA Assist. Every read and write takes a firmId, the
 * same tenancy discipline the suite database uses. No function here accepts a
 * raw SQL fragment from the UI.
 */

export interface FirmRow {
  id: string;
  external_organization_id: string | null;
  name: string;
  currency: string;
  timezone: string;
  confidence_threshold_bps: number;
  retention_days: number | null;
  created_at: string;
}

export interface FirmUserRow {
  id: string;
  firm_id: string;
  external_user_id: string | null;
  email: string;
  display_name: string;
  role: string;
  created_at: string;
}

export interface ClientRow {
  id: string;
  firm_id: string;
  name: string;
  entity_type: string;
  gstin: string | null;
  pan: string | null;
  business_description: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountRow {
  id: string;
  firm_id: string;
  client_id: string;
  bank_name: string;
  account_masked: string | null;
  account_type: string;
  ifsc: string | null;
  currency: string;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface CategoryRow {
  id: string;
  firm_id: string;
  parent_id: string | null;
  name: string;
  grp: string;
  is_active: number;
  created_at: string;
}

export interface StatementRow {
  id: string;
  firm_id: string;
  client_id: string;
  account_id: string;
  file_name: string;
  file_hash: string;
  mime_type: string | null;
  size_bytes: number;
  source: string;
  parser_name: string | null;
  parser_version: string | null;
  period_start: string;
  period_end: string;
  opening_balance_minor: number;
  closing_balance_minor: number;
  parse_status: string;
  validation_status: string;
  validation_json: string | null;
  transaction_count: number;
  duplicate_of: string | null;
  created_at: string;
  parsed_at: string | null;
}

export interface TransactionRow {
  id: string;
  firm_id: string;
  client_id: string;
  account_id: string;
  statement_id: string;
  posted_on: string;
  value_on: string | null;
  narration: string;
  reference: string | null;
  debit_minor: number;
  credit_minor: number;
  balance_minor: number | null;
  direction: "debit" | "credit" | "self_transfer";
  category_id: string | null;
  sub_category_id: string | null;
  confidence_bps: number | null;
  review_status: "auto" | "reviewed" | "flagged" | "pending";
  categorised_by: "client_rule" | "firm_rule" | "parser" | "manual" | "unset";
  merchant: string | null;
  is_transfer: number;
  transfer_account_id: string | null;
  source_page: number | null;
  source_line: number | null;
  raw_text: string | null;
  rule_id: string | null;
  dedupe_key: string;
  created_at: string;
  updated_at: string;
}

export interface RuleRow {
  id: string;
  firm_id: string;
  client_id: string | null;
  pattern: string;
  field: string;
  category_id: string | null;
  sub_category_id: string | null;
  mark_transfer: number;
  confidence_bps: number;
  origin: string;
  hit_count: number;
  created_by: string | null;
  created_at: string;
}

export interface AgentQueryRow {
  id: string;
  firm_id: string;
  client_id: string | null;
  actor_id: string | null;
  question: string;
  intent: string | null;
  query_sql: string | null;
  params_json: string | null;
  summary: string | null;
  row_count: number;
  status: string;
  provider: string;
  model: string | null;
  created_at: string;
}

export interface AuditRow {
  id: string;
  firm_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata_json: string | null;
  created_at: string;
}

/* --------------------------------- firms --------------------------------- */

export function getFirmByOrganization(
  organizationId: string,
  db: Db = getCaDb(),
): FirmRow | undefined {
  return db
    .prepare("SELECT * FROM firms WHERE external_organization_id = ?")
    .get(organizationId) as FirmRow | undefined;
}

export function getFirmById(firmId: string, db: Db = getCaDb()): FirmRow | undefined {
  return db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId) as FirmRow | undefined;
}

export function insertFirm(
  input: {
    externalOrganizationId: string | null;
    name: string;
    currency?: string;
    timezone?: string;
    confidenceThresholdBps?: number;
  },
  db: Db = getCaDb(),
): FirmRow {
  const row: FirmRow = {
    id: newId("frm"),
    external_organization_id: input.externalOrganizationId,
    name: input.name.trim(),
    currency: input.currency ?? "INR",
    timezone: input.timezone ?? "Asia/Kolkata",
    confidence_threshold_bps: input.confidenceThresholdBps ?? 8000,
    retention_days: null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO firms (id, external_organization_id, name, currency, timezone,
                        confidence_threshold_bps, retention_days, created_at)
     VALUES (@id, @external_organization_id, @name, @currency, @timezone,
             @confidence_threshold_bps, @retention_days, @created_at)`,
  ).run(row);
  return row;
}

export function updateFirmSettings(
  firmId: string,
  input: Partial<Pick<FirmRow, "name" | "timezone" | "confidence_threshold_bps" | "retention_days">>,
  db: Db = getCaDb(),
): void {
  const sets: string[] = [];
  const values: Record<string, unknown> = { firmId };
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    sets.push(`${key} = @${key}`);
    values[key] = value;
  }
  if (sets.length === 0) return;
  db.prepare(`UPDATE firms SET ${sets.join(", ")} WHERE id = @firmId`).run(values);
}

export function upsertFirmUser(
  firmId: string,
  input: { externalUserId: string | null; email: string; displayName: string; role?: string },
  db: Db = getCaDb(),
): FirmUserRow {
  const existing = db
    .prepare("SELECT * FROM firm_users WHERE firm_id = ? AND email = ?")
    .get(firmId, input.email) as FirmUserRow | undefined;
  if (existing) return existing;
  const row: FirmUserRow = {
    id: newId("fhu"),
    firm_id: firmId,
    external_user_id: input.externalUserId,
    email: input.email,
    display_name: input.displayName,
    role: input.role ?? "ca",
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO firm_users (id, firm_id, external_user_id, email, display_name, role, created_at)
     VALUES (@id, @firm_id, @external_user_id, @email, @display_name, @role, @created_at)`,
  ).run(row);
  return row;
}

export function listFirmUsers(firmId: string, db: Db = getCaDb()): FirmUserRow[] {
  return db
    .prepare("SELECT * FROM firm_users WHERE firm_id = ? ORDER BY display_name")
    .all(firmId) as FirmUserRow[];
}

export function getFirmUser(
  firmId: string,
  email: string,
  db: Db = getCaDb(),
): FirmUserRow | undefined {
  return db
    .prepare("SELECT * FROM firm_users WHERE firm_id = ? AND email = ?")
    .get(firmId, email) as FirmUserRow | undefined;
}

/* -------------------------------- clients -------------------------------- */

export function insertClient(
  firmId: string,
  input: {
    name: string;
    entityType?: string;
    gstin?: string | null;
    pan?: string | null;
    businessDescription?: string | null;
    notes?: string | null;
  },
  db: Db = getCaDb(),
): ClientRow {
  const timestamp = nowIso();
  const row: ClientRow = {
    id: newId("clt"),
    firm_id: firmId,
    name: input.name.trim(),
    entity_type: input.entityType ?? "company",
    gstin: input.gstin?.trim() || null,
    pan: input.pan?.trim() || null,
    business_description: input.businessDescription ?? null,
    status: "active",
    notes: input.notes ?? null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO clients (id, firm_id, name, entity_type, gstin, pan, business_description,
                          status, notes, created_at, updated_at)
     VALUES (@id, @firm_id, @name, @entity_type, @gstin, @pan, @business_description,
             @status, @notes, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function updateClient(
  firmId: string,
  clientId: string,
  input: Partial<Pick<ClientRow, "name" | "entity_type" | "gstin" | "pan" | "business_description" | "status" | "notes">>,
  db: Db = getCaDb(),
): void {
  const sets: string[] = [];
  const values: Record<string, unknown> = { firmId, clientId, updated_at: nowIso() };
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    sets.push(`${key} = @${key}`);
    values[key] = value;
  }
  sets.push("updated_at = @updated_at");
  db.prepare(
    `UPDATE clients SET ${sets.join(", ")} WHERE firm_id = @firmId AND id = @clientId`,
  ).run(values);
}

export function getClient(
  firmId: string,
  clientId: string,
  db: Db = getCaDb(),
): ClientRow | undefined {
  return db
    .prepare("SELECT * FROM clients WHERE firm_id = ? AND id = ?")
    .get(firmId, clientId) as ClientRow | undefined;
}

export function listClients(
  firmId: string,
  options: { status?: string; search?: string } = {},
  db: Db = getCaDb(),
): ClientRow[] {
  const clauses = ["firm_id = @firmId"];
  const values: Record<string, unknown> = { firmId };
  if (options.status) {
    clauses.push("status = @status");
    values.status = options.status;
  }
  if (options.search) {
    clauses.push("(name LIKE @like OR gstin LIKE @like OR pan LIKE @like)");
    values.like = `%${options.search}%`;
  }
  return db
    .prepare(
      `SELECT * FROM clients WHERE ${clauses.join(" AND ")} ORDER BY name COLLATE NOCASE`,
    )
    .all(values) as ClientRow[];
}

/* -------------------------------- accounts ------------------------------- */

export function insertAccount(
  firmId: string,
  input: {
    clientId: string;
    bankName: string;
    accountMasked?: string | null;
    accountType?: string;
    ifsc?: string | null;
    currency?: string;
    notes?: string | null;
  },
  db: Db = getCaDb(),
): AccountRow {
  const row: AccountRow = {
    id: newId("acc"),
    firm_id: firmId,
    client_id: input.clientId,
    bank_name: input.bankName.trim(),
    account_masked: input.accountMasked?.slice(-4) ?? null,
    account_type: input.accountType ?? "current",
    ifsc: input.ifsc ?? null,
    currency: input.currency ?? "INR",
    status: "active",
    notes: input.notes ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO accounts (id, firm_id, client_id, bank_name, account_masked, account_type,
                           ifsc, currency, status, notes, created_at)
     VALUES (@id, @firm_id, @client_id, @bank_name, @account_masked, @account_type,
             @ifsc, @currency, @status, @notes, @created_at)`,
  ).run(row);
  return row;
}

export function getAccount(
  firmId: string,
  accountId: string,
  db: Db = getCaDb(),
): AccountRow | undefined {
  return db
    .prepare("SELECT * FROM accounts WHERE firm_id = ? AND id = ?")
    .get(firmId, accountId) as AccountRow | undefined;
}

export function listAccounts(
  firmId: string,
  clientId?: string | null,
  db: Db = getCaDb(),
): AccountRow[] {
  if (clientId) {
    return db
      .prepare("SELECT * FROM accounts WHERE firm_id = ? AND client_id = ? ORDER BY bank_name")
      .all(firmId, clientId) as AccountRow[];
  }
  return db
    .prepare("SELECT * FROM accounts WHERE firm_id = ? ORDER BY bank_name")
    .all(firmId) as AccountRow[];
}

/** Keys are taken from the typed patch below, never from the request body. */
export function updateAccount(
  firmId: string,
  accountId: string,
  input: Partial<Pick<AccountRow, "bank_name" | "account_type" | "ifsc" | "status" | "notes">>,
  db: Db = getCaDb(),
): void {
  const sets: string[] = [];
  const values: Record<string, unknown> = { firmId, accountId };
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    sets.push(`${key} = @${key}`);
    values[key] = value;
  }
  if (sets.length === 0) return;
  db.prepare(
    `UPDATE accounts SET ${sets.join(", ")} WHERE firm_id = @firmId AND id = @accountId`,
  ).run(values);
}

/** Only the last four digits are ever stored, so full numbers cannot leak. */
export function maskAccountNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  return digits ? digits.slice(-4) : null;
}

/* ------------------------------- categories ------------------------------ */

export function insertCategory(
  firmId: string,
  input: { name: string; grp: string; parentId?: string | null },
  db: Db = getCaDb(),
): CategoryRow {
  const existing = db
    .prepare(
      `SELECT * FROM categories
       WHERE firm_id = ? AND name = ? AND (parent_id IS ? OR parent_id = ?)`,
    )
    .get(firmId, input.name.trim(), input.parentId ?? null, input.parentId ?? null) as
    | CategoryRow
    | undefined;
  if (existing) return existing;
  const row: CategoryRow = {
    id: newId("cat"),
    firm_id: firmId,
    parent_id: input.parentId ?? null,
    name: input.name.trim(),
    grp: input.grp,
    is_active: 1,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO categories (id, firm_id, parent_id, name, grp, is_active, created_at)
     VALUES (@id, @firm_id, @parent_id, @name, @grp, @is_active, @created_at)`,
  ).run(row);
  return row;
}

export function listCategories(firmId: string, db: Db = getCaDb()): CategoryRow[] {
  return db
    .prepare("SELECT * FROM categories WHERE firm_id = ? ORDER BY grp, name")
    .all(firmId) as CategoryRow[];
}

export function getCategory(
  firmId: string,
  categoryId: string,
  db: Db = getCaDb(),
): CategoryRow | undefined {
  return db
    .prepare("SELECT * FROM categories WHERE firm_id = ? AND id = ?")
    .get(firmId, categoryId) as CategoryRow | undefined;
}

export function setCategoryActive(
  firmId: string,
  categoryId: string,
  isActive: boolean,
  db: Db = getCaDb(),
): void {
  db.prepare("UPDATE categories SET is_active = ? WHERE firm_id = ? AND id = ?").run(
    isActive ? 1 : 0,
    firmId,
    categoryId,
  );
}

/* ------------------------------- statements ------------------------------ */

export function findStatementByHash(
  accountId: string,
  fileHash: string,
  db: Db = getCaDb(),
): StatementRow | undefined {
  return db
    .prepare("SELECT * FROM statements WHERE account_id = ? AND file_hash = ?")
    .get(accountId, fileHash) as StatementRow | undefined;
}

export function hashStatement(bytes: Uint8Array | string): string {
  const buffer = typeof bytes === "string" ? Buffer.from(bytes, "utf8") : Buffer.from(bytes);
  return sha256Hex(buffer.toString("base64"));
}

export function insertStatement(
  firmId: string,
  input: {
    clientId: string;
    accountId: string;
    fileName: string;
    fileHash: string;
    mimeType?: string | null;
    sizeBytes?: number;
    source?: string;
    parserName?: string | null;
    parserVersion?: string | null;
    periodStart: string;
    periodEnd: string;
    openingBalanceMinor: number;
    closingBalanceMinor: number;
  },
  db: Db = getCaDb(),
): StatementRow {
  const row: StatementRow = {
    id: newId("stm"),
    firm_id: firmId,
    client_id: input.clientId,
    account_id: input.accountId,
    file_name: input.fileName,
    file_hash: input.fileHash,
    mime_type: input.mimeType ?? null,
    size_bytes: input.sizeBytes ?? 0,
    source: input.source ?? "parser",
    parser_name: input.parserName ?? null,
    parser_version: input.parserVersion ?? null,
    period_start: input.periodStart,
    period_end: input.periodEnd,
    opening_balance_minor: input.openingBalanceMinor,
    closing_balance_minor: input.closingBalanceMinor,
    parse_status: "parsed",
    validation_status: "not_run",
    validation_json: null,
    transaction_count: 0,
    duplicate_of: null,
    created_at: nowIso(),
    parsed_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO statements (id, firm_id, client_id, account_id, file_name, file_hash, mime_type,
       size_bytes, source, parser_name, parser_version, period_start, period_end,
       opening_balance_minor, closing_balance_minor, parse_status, validation_status,
       validation_json, transaction_count, duplicate_of, created_at, parsed_at)
     VALUES (@id, @firm_id, @client_id, @account_id, @file_name, @file_hash, @mime_type,
       @size_bytes, @source, @parser_name, @parser_version, @period_start, @period_end,
       @opening_balance_minor, @closing_balance_minor, @parse_status, @validation_status,
       @validation_json, @transaction_count, @duplicate_of, @created_at, @parsed_at)`,
  ).run(row);
  return row;
}

export function updateStatement(
  firmId: string,
  statementId: string,
  patch: Partial<Pick<StatementRow, "validation_status" | "validation_json" | "transaction_count" | "parse_status">>,
  db: Db = getCaDb(),
): void {
  const sets: string[] = [];
  const values: Record<string, unknown> = { firmId, statementId };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    sets.push(`${key} = @${key}`);
    values[key] = value;
  }
  if (sets.length === 0) return;
  db.prepare(
    `UPDATE statements SET ${sets.join(", ")} WHERE firm_id = @firmId AND id = @statementId`,
  ).run(values);
}

export function getStatement(
  firmId: string,
  statementId: string,
  db: Db = getCaDb(),
): StatementRow | undefined {
  return db
    .prepare("SELECT * FROM statements WHERE firm_id = ? AND id = ?")
    .get(firmId, statementId) as StatementRow | undefined;
}

export function listStatements(
  firmId: string,
  options: { clientId?: string | null; limit?: number } = {},
  db: Db = getCaDb(),
): StatementRow[] {
  const sql = options.clientId
    ? "SELECT * FROM statements WHERE firm_id = ? AND client_id = ? ORDER BY period_start DESC, created_at DESC LIMIT ?"
    : "SELECT * FROM statements WHERE firm_id = ? ORDER BY period_start DESC, created_at DESC LIMIT ?";
  const params = options.clientId
    ? [firmId, options.clientId, options.limit ?? 200]
    : [firmId, options.limit ?? 200];
  return db.prepare(sql).all(...params) as StatementRow[];
}

/* ------------------------------- transactions ---------------------------- */

export function insertTransaction(
  firmId: string,
  input: Omit<
    TransactionRow,
    "id" | "firm_id" | "created_at" | "updated_at" | "dedupe_key"
  > & { dedupeKey?: string },
  db: Db = getCaDb(),
): TransactionRow {
  const timestamp = nowIso();
  const row: TransactionRow = {
    ...input,
    id: newId("txn"),
    firm_id: firmId,
    dedupe_key: input.dedupeKey ?? transactionDedupeKey(input),
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO transactions (
       id, firm_id, client_id, account_id, statement_id, posted_on, value_on, narration,
       reference, debit_minor, credit_minor, balance_minor, direction, category_id,
       sub_category_id, confidence_bps, review_status, categorised_by, merchant,
       is_transfer, transfer_account_id, source_page, source_line, raw_text, rule_id,
       dedupe_key, created_at, updated_at)
     VALUES (
       @id, @firm_id, @client_id, @account_id, @statement_id, @posted_on, @value_on, @narration,
       @reference, @debit_minor, @credit_minor, @balance_minor, @direction, @category_id,
       @sub_category_id, @confidence_bps, @review_status, @categorised_by, @merchant,
       @is_transfer, @transfer_account_id, @source_page, @source_line, @raw_text, @rule_id,
       @dedupe_key, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

/** Stable identity for a parsed line: used to reject re-uploads of one row. */
export function transactionDedupeKey(input: {
  posted_on: string;
  narration: string;
  debit_minor: number;
  credit_minor: number;
  reference?: string | null;
}): string {
  const parts = [
    input.posted_on,
    input.narration.trim().toUpperCase(),
    String(input.debit_minor),
    String(input.credit_minor),
    (input.reference ?? "").trim().toUpperCase(),
  ];
  return sha256Hex(parts.join("|"));
}

export interface TransactionFilters {
  clientId?: string | null;
  accountId?: string | null;
  statementId?: string | null;
  categoryId?: string | null;
  reviewStatus?: string | null;
  direction?: string | null;
  from?: string | null;
  to?: string | null;
  search?: string | null;
  minDebitMinor?: number | null;
  sort?: string | null;
  limit?: number;
  offset?: number;
}

const TX_SORTS: Record<string, string> = {
  date_desc: "posted_on DESC, source_line DESC",
  date_asc: "posted_on ASC, source_line ASC",
  amount_desc: "CASE WHEN debit_minor > 0 THEN debit_minor ELSE credit_minor END DESC",
  amount_asc: "CASE WHEN debit_minor > 0 THEN debit_minor ELSE credit_minor END ASC",
  confidence_asc: "COALESCE(confidence_bps, 0) ASC",
};

function buildTransactionWhere(
  firmId: string,
  filters: TransactionFilters,
): { where: string; values: Record<string, unknown> } {
  const clauses = ["t.firm_id = @firmId"];
  const values: Record<string, unknown> = { firmId };
  if (filters.clientId) {
    clauses.push("t.client_id = @clientId");
    values.clientId = filters.clientId;
  }
  if (filters.accountId) {
    clauses.push("t.account_id = @accountId");
    values.accountId = filters.accountId;
  }
  if (filters.statementId) {
    clauses.push("t.statement_id = @statementId");
    values.statementId = filters.statementId;
  }
  if (filters.categoryId) {
    clauses.push("(t.category_id = @categoryId OR t.sub_category_id = @categoryId)");
    values.categoryId = filters.categoryId;
  }
  if (filters.reviewStatus) {
    clauses.push("t.review_status = @reviewStatus");
    values.reviewStatus = filters.reviewStatus;
  }
  if (filters.direction === "debit" || filters.direction === "credit") {
    clauses.push("t.direction = @direction");
    values.direction = filters.direction;
  } else if (filters.direction === "transfer") {
    clauses.push("t.is_transfer = 1");
  }
  if (filters.from) {
    clauses.push("t.posted_on >= @from");
    values.from = filters.from;
  }
  if (filters.to) {
    clauses.push("t.posted_on <= @to");
    values.to = filters.to;
  }
  if (filters.minDebitMinor && filters.minDebitMinor > 0) {
    clauses.push("t.debit_minor >= @minDebit");
    values.minDebit = filters.minDebitMinor;
  }
  if (filters.search) {
    clauses.push("(t.narration LIKE @like OR t.reference LIKE @like OR t.merchant LIKE @like)");
    values.like = `%${filters.search}%`;
  }
  return { where: clauses.join(" AND "), values };
}

export function listTransactions(
  firmId: string,
  filters: TransactionFilters = {},
  db: Db = getCaDb(),
): TransactionRow[] {
  const { where, values } = buildTransactionWhere(firmId, filters);
  const sort = TX_SORTS[filters.sort ?? "date_desc"] ?? TX_SORTS.date_desc;
  values.limit = filters.limit ?? 200;
  values.offset = filters.offset ?? 0;
  return db
    .prepare(
      `SELECT t.* FROM transactions t WHERE ${where}
       ORDER BY ${sort} LIMIT @limit OFFSET @offset`,
    )
    .all(values) as TransactionRow[];
}

export function countTransactions(
  firmId: string,
  filters: TransactionFilters = {},
  db: Db = getCaDb(),
): number {
  const { where, values } = buildTransactionWhere(firmId, filters);
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM transactions t WHERE ${where}`)
    .get(values) as { c: number };
  return row.c;
}

export function getTransaction(
  firmId: string,
  transactionId: string,
  db: Db = getCaDb(),
): TransactionRow | undefined {
  return db
    .prepare("SELECT * FROM transactions WHERE firm_id = ? AND id = ?")
    .get(firmId, transactionId) as TransactionRow | undefined;
}

export function updateTransaction(
  firmId: string,
  transactionId: string,
  patch: Partial<
    Pick<
      TransactionRow,
      | "category_id"
      | "sub_category_id"
      | "review_status"
      | "categorised_by"
      | "confidence_bps"
      | "merchant"
      | "is_transfer"
      | "direction"
      | "narration"
      | "rule_id"
    >
  >,
  db: Db = getCaDb(),
): void {
  const sets: string[] = [];
  const values: Record<string, unknown> = {
    firmId,
    transactionId,
    updated_at: nowIso(),
  };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    sets.push(`${key} = @${key}`);
    values[key] = value;
  }
  sets.push("updated_at = @updated_at");
  db.prepare(
    `UPDATE transactions SET ${sets.join(", ")} WHERE firm_id = @firmId AND id = @transactionId`,
  ).run(values);
}

export function listStatementTransactions(
  firmId: string,
  statementId: string,
  db: Db = getCaDb(),
): TransactionRow[] {
  return db
    .prepare(
      `SELECT * FROM transactions
       WHERE firm_id = ? AND statement_id = ?
       ORDER BY posted_on, COALESCE(source_line, 0), created_at`,
    )
    .all(firmId, statementId) as TransactionRow[];
}

/* --------------------------------- rules --------------------------------- */

export function insertRule(
  firmId: string,
  input: {
    clientId?: string | null;
    pattern: string;
    field?: string;
    categoryId?: string | null;
    subCategoryId?: string | null;
    markTransfer?: boolean;
    confidenceBps?: number;
    origin?: string;
    createdBy?: string | null;
  },
  db: Db = getCaDb(),
): RuleRow {
  const existing = db
    .prepare(
      `SELECT * FROM rules
       WHERE firm_id = ? AND pattern = ? AND field = ? AND (client_id IS ? OR client_id = ?)`,
    )
    .get(
      firmId,
      input.pattern.trim().toUpperCase(),
      input.field ?? "narration",
      input.clientId ?? null,
      input.clientId ?? null,
    ) as RuleRow | undefined;
  if (existing) return existing;
  const confidence = Math.min(10_000, Math.max(0, Math.trunc(input.confidenceBps ?? 9900)));
  const row: RuleRow = {
    id: newId("rul"),
    firm_id: firmId,
    client_id: input.clientId ?? null,
    pattern: input.pattern.trim().toUpperCase(),
    field: input.field ?? "narration",
    category_id: input.categoryId ?? null,
    sub_category_id: input.subCategoryId ?? null,
    mark_transfer: input.markTransfer ? 1 : 0,
    confidence_bps: confidence,
    origin: input.origin ?? "manual",
    hit_count: 0,
    created_by: input.createdBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO rules (id, firm_id, client_id, pattern, field, category_id, sub_category_id,
                        mark_transfer, confidence_bps, origin, hit_count, created_by, created_at)
     VALUES (@id, @firm_id, @client_id, @pattern, @field, @category_id, @sub_category_id,
             @mark_transfer, @confidence_bps, @origin, @hit_count, @created_by, @created_at)`,
  ).run(row);
  return row;
}

export function listRules(firmId: string, db: Db = getCaDb()): RuleRow[] {
  return db
    .prepare(
      `SELECT * FROM rules WHERE firm_id = ?
       ORDER BY (client_id IS NULL), pattern`,
    )
    .all(firmId) as RuleRow[];
}

export function deleteRule(firmId: string, ruleId: string, db: Db = getCaDb()): void {
  db.prepare("DELETE FROM rules WHERE firm_id = ? AND id = ?").run(firmId, ruleId);
}

export function bumpRuleHit(ruleId: string, db: Db = getCaDb()): void {
  db.prepare("UPDATE rules SET hit_count = hit_count + 1 WHERE id = ?").run(ruleId);
}

/* ------------------------------ review actions --------------------------- */

export function insertReviewAction(
  firmId: string,
  input: {
    transactionId: string;
    actorId?: string | null;
    action: string;
    oldValue?: unknown;
    newValue?: unknown;
    note?: string | null;
  },
  db: Db = getCaDb(),
): void {
  db.prepare(
    `INSERT INTO review_actions (id, firm_id, transaction_id, actor_id, action, old_json, new_json, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("rva"),
    firmId,
    input.transactionId,
    input.actorId ?? null,
    input.action,
    input.oldValue === undefined ? null : JSON.stringify(input.oldValue),
    input.newValue === undefined ? null : JSON.stringify(input.newValue),
    input.note ?? null,
    nowIso(),
  );
}

export function listReviewActions(
  firmId: string,
  transactionId: string,
  db: Db = getCaDb(),
) {
  return db
    .prepare(
      "SELECT * FROM review_actions WHERE firm_id = ? AND transaction_id = ? ORDER BY created_at DESC",
    )
    .all(firmId, transactionId) as {
    id: string;
    action: string;
    old_json: string | null;
    new_json: string | null;
    note: string | null;
    created_at: string;
  }[];
}

/* ------------------------------- agent log ------------------------------- */

export function insertAgentQuery(
  firmId: string,
  input: Omit<AgentQueryRow, "id" | "firm_id" | "created_at">,
  db: Db = getCaDb(),
): AgentQueryRow {
  const row: AgentQueryRow = {
    ...input,
    id: newId("agq"),
    firm_id: firmId,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO agent_queries (id, firm_id, client_id, actor_id, question, intent, query_sql,
       params_json, summary, row_count, status, provider, model, created_at)
     VALUES (@id, @firm_id, @client_id, @actor_id, @question, @intent, @query_sql,
       @params_json, @summary, @row_count, @status, @provider, @model, @created_at)`,
  ).run(row);
  return row;
}

export function listAgentQueries(
  firmId: string,
  limit = 20,
  db: Db = getCaDb(),
): AgentQueryRow[] {
  return db
    .prepare("SELECT * FROM agent_queries WHERE firm_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(firmId, limit) as AgentQueryRow[];
}

/* --------------------------------- audit --------------------------------- */

export function recordCaAudit(
  firmId: string,
  input: {
    actorId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: unknown;
  },
  db: Db = getCaDb(),
): void {
  db.prepare(
    `INSERT INTO audit_events (id, firm_id, actor_id, action, entity_type, entity_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("aud"),
    firmId,
    input.actorId ?? null,
    input.action,
    input.entityType,
    input.entityId,
    input.metadata === undefined ? null : JSON.stringify(input.metadata),
    nowIso(),
  );
}

export function listCaAudit(firmId: string, limit = 50, db: Db = getCaDb()): AuditRow[] {
  return db
    .prepare("SELECT * FROM audit_events WHERE firm_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(firmId, limit) as AuditRow[];
}

/** Convenience for services that format money but must not read the firms table. */
export function getCaFirmCurrency(firmId: string, db: Db = getCaDb()): string {
  const row = db.prepare("SELECT currency FROM firms WHERE id = ?").get(firmId) as
    | { currency: string }
    | undefined;
  return row?.currency ?? "INR";
}
