import { getCaDb, type Db } from "@/server/ca/connection";

/**
 * Ledger analytics.
 *
 * Every figure the CA Assist UI shows comes from one of these queries, and every query
 * is scoped by firm_id first. Transfers are excluded from income and expense by the
 * `is_transfer = 0` condition, not by a subtraction afterwards — that single condition
 * is what stops "moved ₹2L from savings" from reading as ₹2L of revenue.
 */

export interface LedgerScope {
  clientId?: string | null;
  accountId?: string | null;
  statementId?: string | null;
  from?: string | null;
  to?: string | null;
}

interface Built {
  where: string;
  values: Record<string, unknown>;
}

function scopeConditions(scope: LedgerScope, alias = "t"): Built {
  const clauses: string[] = [];
  const values: Record<string, unknown> = {};
  if (scope.clientId) {
    clauses.push(`${alias}.client_id = @clientId`);
    values.clientId = scope.clientId;
  }
  if (scope.accountId) {
    clauses.push(`${alias}.account_id = @accountId`);
    values.accountId = scope.accountId;
  }
  if (scope.statementId) {
    clauses.push(`${alias}.statement_id = @statementId`);
    values.statementId = scope.statementId;
  }
  if (scope.from) {
    clauses.push(`${alias}.posted_on >= @from`);
    values.from = scope.from;
  }
  if (scope.to) {
    clauses.push(`${alias}.posted_on <= @to`);
    values.to = scope.to;
  }
  return { where: clauses.length > 0 ? ` AND ${clauses.join(" AND ")}` : "", values };
}

export interface FlowSummary {
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  transferInMinor: number;
  transferOutMinor: number;
  lineCount: number;
  firstOn: string | null;
  lastOn: string | null;
}

export function flowSummary(firmId: string, scope: LedgerScope = {}, db: Db = getCaDb()): FlowSummary {
  const built = scopeConditions(scope);
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.credit_minor ELSE 0 END), 0) AS income_minor,
         COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.debit_minor  ELSE 0 END), 0) AS expense_minor,
         COALESCE(SUM(CASE WHEN t.is_transfer = 1 THEN t.credit_minor ELSE 0 END), 0) AS transfer_in_minor,
         COALESCE(SUM(CASE WHEN t.is_transfer = 1 THEN t.debit_minor  ELSE 0 END), 0) AS transfer_out_minor,
         COUNT(*) AS line_count,
         MIN(t.posted_on) AS first_on,
         MAX(t.posted_on) AS last_on
       FROM transactions t WHERE t.firm_id = @firmId${built.where}`,
    )
    .get({ firmId, ...built.values }) as Record<string, number | string | null>;
  const incomeMinor = Number(row.income_minor);
  const expenseMinor = Number(row.expense_minor);
  return {
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
    transferInMinor: Number(row.transfer_in_minor),
    transferOutMinor: Number(row.transfer_out_minor),
    lineCount: Number(row.line_count),
    firstOn: row.first_on === null ? null : String(row.first_on),
    lastOn: row.last_on === null ? null : String(row.last_on),
  };
}

export interface MonthFlow {
  month: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  lineCount: number;
}

export function monthlyCashflow(firmId: string, scope: LedgerScope = {}, db: Db = getCaDb()): MonthFlow[] {
  const built = scopeConditions(scope);
  const rows = db
    .prepare(
      `SELECT substr(t.posted_on, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.credit_minor ELSE 0 END), 0) AS income_minor,
              COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.debit_minor  ELSE 0 END), 0) AS expense_minor,
              COUNT(*) AS line_count
       FROM transactions t WHERE t.firm_id = @firmId${built.where}
       GROUP BY month ORDER BY month`,
    )
    .all({ firmId, ...built.values }) as Record<string, string | number>[];
  return rows.map((row) => {
    const incomeMinor = Number(row.income_minor);
    const expenseMinor = Number(row.expense_minor);
    return {
      month: String(row.month),
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
      lineCount: Number(row.line_count),
    };
  });
}

export interface CategoryBreakdownRow {
  categoryId: string;
  name: string;
  grp: string;
  amountMinor: number;
  shareBps: number;
  lineCount: number;
  largestOn: string | null;
  children: { categoryId: string; name: string; amountMinor: number; lineCount: number }[];
}

/** Parent-category totals with their sub-category split, so a click can drill in. */
export function categoryBreakdown(
  firmId: string,
  grp: "income" | "expense",
  scope: LedgerScope = {},
  limit = 12,
  db: Db = getCaDb(),
): CategoryBreakdownRow[] {
  const built = scopeConditions(scope);
  const parents = db
    .prepare(
      `SELECT c.id AS category_id, c.name AS name, c.grp AS grp,
              SUM(CASE WHEN @grp = 'income' THEN t.credit_minor ELSE t.debit_minor END) AS amount_minor,
              COUNT(*) AS line_count,
              MAX(t.posted_on) AS largest_on
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND c.grp = @grp AND t.category_id IS NOT NULL${built.where}
       GROUP BY c.id, c.name, c.grp
       ORDER BY amount_minor DESC
       LIMIT @limit`,
    )
    .all({ firmId, grp, limit, ...built.values }) as Record<string, string | number | null>[];

  const totals = parents.reduce((sum, row) => sum + Number(row.amount_minor), 0);
  const childSql = db.prepare(
    `SELECT c.id AS category_id, c.name AS name,
            SUM(CASE WHEN @grp = 'income' THEN t.credit_minor ELSE t.debit_minor END) AS amount_minor,
            COUNT(*) AS line_count
     FROM transactions t
     JOIN categories c ON c.id = t.sub_category_id
     WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND c.parent_id = @parentId
     GROUP BY c.id, c.name
     ORDER BY amount_minor DESC`,
  );

  return parents.map((row) => {
    const amountMinor = Number(row.amount_minor);
    return {
      categoryId: String(row.category_id),
      name: String(row.name),
      grp: String(row.grp),
      amountMinor,
      shareBps: totals > 0 ? Math.round((amountMinor * 10_000) / totals) : 0,
      lineCount: Number(row.line_count),
      largestOn: row.largest_on === null ? null : String(row.largest_on),
      children: (childSql.all({ firmId, grp, parentId: String(row.category_id) }) as Record<
        string,
        string | number
      >[]).map((child) => ({
        categoryId: String(child.category_id),
        name: String(child.name),
        amountMinor: Number(child.amount_minor),
        lineCount: Number(child.line_count),
      })),
    };
  });
}

export function uncategorisedMinor(
  firmId: string,
  scope: LedgerScope = {},
  db: Db = getCaDb(),
): { debitMinor: number; creditMinor: number; lineCount: number } {
  const built = scopeConditions(scope);
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(t.debit_minor), 0) AS debit_minor,
              COALESCE(SUM(t.credit_minor), 0) AS credit_minor,
              COUNT(*) AS line_count
       FROM transactions t
       WHERE t.firm_id = @firmId AND t.category_id IS NULL AND t.is_transfer = 0${built.where}`,
    )
    .get({ firmId, ...built.values }) as Record<string, number>;
  return {
    debitMinor: Number(row.debit_minor),
    creditMinor: Number(row.credit_minor),
    lineCount: Number(row.line_count),
  };
}

export interface MerchantRow {
  name: string;
  amountMinor: number;
  lineCount: number;
  lastOn: string | null;
}

export function topMerchants(
  firmId: string,
  scope: LedgerScope = {},
  limit = 10,
  db: Db = getCaDb(),
): MerchantRow[] {
  const built = scopeConditions(scope);
  const rows = db
    .prepare(
      `SELECT COALESCE(NULLIF(t.merchant, ''), 'Unidentified') AS name,
              SUM(t.debit_minor) AS amount_minor,
              COUNT(*) AS line_count,
              MAX(t.posted_on) AS last_on
       FROM transactions t
       WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.debit_minor > 0${built.where}
       GROUP BY name
       ORDER BY amount_minor DESC
       LIMIT @limit`,
    )
    .all({ firmId, limit, ...built.values }) as Record<string, string | number | null>[];
  return rows.map((row) => ({
    name: String(row.name),
    amountMinor: Number(row.amount_minor),
    lineCount: Number(row.line_count),
    lastOn: row.last_on === null ? null : String(row.last_on),
  }));
}

export interface ReviewStats {
  total: number;
  pending: number;
  flagged: number;
  auto: number;
  reviewed: number;
  uncategorised: number;
  lowConfidence: number;
  /** 0..10000: share of non-transfer lines a human has not had to touch. */
  automatedBps: number;
}

export function reviewStats(firmId: string, scope: LedgerScope = {}, db: Db = getCaDb()): ReviewStats {
  const built = scopeConditions(scope);
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN t.review_status = 'pending'  THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN t.review_status = 'flagged'  THEN 1 ELSE 0 END) AS flagged,
              SUM(CASE WHEN t.review_status = 'auto'     THEN 1 ELSE 0 END) AS auto_count,
              SUM(CASE WHEN t.review_status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed,
              SUM(CASE WHEN t.category_id IS NULL AND t.is_transfer = 0 THEN 1 ELSE 0 END) AS uncategorised,
              SUM(CASE WHEN t.confidence_bps IS NOT NULL AND t.confidence_bps < 8000 THEN 1 ELSE 0 END) AS low_confidence
       FROM transactions t WHERE t.firm_id = @firmId${built.where}`,
    )
    .get({ firmId, ...built.values }) as Record<string, number | null>;
  const total = Number(row.total);
  const auto = Number(row.auto_count);
  const reviewed = Number(row.reviewed);
  return {
    total,
    pending: Number(row.pending),
    flagged: Number(row.flagged),
    auto,
    reviewed,
    uncategorised: Number(row.uncategorised),
    lowConfidence: Number(row.low_confidence),
    automatedBps: total > 0 ? Math.round(((auto + reviewed) * 10_000) / total) : 0,
  };
}

export interface AccountFlow {
  accountId: string;
  bankName: string;
  accountMasked: string | null;
  accountType: string;
  clientId: string;
  clientName: string;
  incomeMinor: number;
  expenseMinor: number;
  transferMinor: number;
  lineCount: number;
  lastOn: string | null;
}

export function accountFlows(firmId: string, scope: LedgerScope = {}, db: Db = getCaDb()): AccountFlow[] {
  const built = scopeConditions(scope);
  const rows = db
    .prepare(
      `SELECT a.id AS account_id, a.bank_name, a.account_masked, a.account_type,
              a.client_id, cl.name AS client_name,
              COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.credit_minor ELSE 0 END), 0) AS income_minor,
              COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.debit_minor  ELSE 0 END), 0) AS expense_minor,
              COALESCE(SUM(CASE WHEN t.is_transfer = 1 THEN t.debit_minor + t.credit_minor ELSE 0 END), 0) AS transfer_minor,
              COUNT(t.id) AS line_count,
              MAX(t.posted_on) AS last_on
       FROM accounts a
       JOIN clients cl ON cl.id = a.client_id AND cl.firm_id = a.firm_id
       LEFT JOIN transactions t ON t.account_id = a.id AND t.firm_id = a.firm_id${built.where}
       WHERE a.firm_id = @firmId
       GROUP BY a.id
       ORDER BY (income_minor + expense_minor) DESC`,
    )
    .all({ firmId, ...built.values }) as Record<string, string | number | null>[];
  return rows.map((row) => ({
    accountId: String(row.account_id),
    bankName: String(row.bank_name),
    accountMasked: row.account_masked === null ? null : String(row.account_masked),
    accountType: String(row.account_type),
    clientId: String(row.client_id),
    clientName: String(row.client_name),
    incomeMinor: Number(row.income_minor),
    expenseMinor: Number(row.expense_minor),
    transferMinor: Number(row.transfer_minor),
    lineCount: Number(row.line_count),
    lastOn: row.last_on === null ? null : String(row.last_on),
  }));
}

export interface StatementHealth {
  total: number;
  passed: number;
  failed: number;
  notRun: number;
  duplicates: number;
  completeBps: number;
  lastParsedAt: string | null;
}

export function statementHealth(firmId: string, clientId?: string | null, db: Db = getCaDb()): StatementHealth {
  const args: Record<string, unknown> = { firmId, clientId: clientId ?? null };
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN validation_status = 'passed' THEN 1 ELSE 0 END) AS passed,
              SUM(CASE WHEN validation_status = 'failed' THEN 1 ELSE 0 END) AS failed,
              SUM(CASE WHEN validation_status = 'not_run' OR validation_status IS NULL THEN 1 ELSE 0 END) AS not_run,
              SUM(CASE WHEN duplicate_of IS NOT NULL THEN 1 ELSE 0 END) AS duplicates,
              MAX(parsed_at) AS last_parsed_at
       FROM statements WHERE firm_id = @firmId AND (@clientId IS NULL OR client_id = @clientId)`,
    )
    .get(args) as Record<string, number | string | null>;
  const total = Number(row.total);
  const passed = Number(row.passed);
  return {
    total,
    passed,
    failed: Number(row.failed),
    notRun: Number(row.not_run),
    duplicates: Number(row.duplicates),
    completeBps: total > 0 ? Math.round((passed * 10_000) / total) : 0,
    lastParsedAt: row.last_parsed_at === null ? null : String(row.last_parsed_at),
  };
}

export interface CoverageMonth {
  month: string;
  statementCount: number;
  validatedCount: number;
  lineCount: number;
  incomeMinor: number;
  expenseMinor: number;
  missing: boolean;
}

/**
 * Month-by-month completeness for one client: the gap list a CA actually works from.
 * A month with transactions but no validated statement is still a gap.
 */
export function statementCoverage(firmId: string, clientId: string, db: Db = getCaDb()): CoverageMonth[] {
  const bounds = db
    .prepare(
      `SELECT MIN(posted_on) AS first_on, MAX(posted_on) AS last_on
       FROM transactions WHERE firm_id = ? AND client_id = ?`,
    )
    .get(firmId, clientId) as { first_on: string | null; last_on: string | null };
  if (!bounds.first_on || !bounds.last_on) return [];
  const months = db
    .prepare(
      `SELECT substr(posted_on, 1, 7) AS month,
              COUNT(*) AS line_count,
              COALESCE(SUM(CASE WHEN is_transfer = 0 THEN credit_minor ELSE 0 END), 0) AS income_minor,
              COALESCE(SUM(CASE WHEN is_transfer = 0 THEN debit_minor  ELSE 0 END), 0) AS expense_minor
       FROM transactions WHERE firm_id = @firmId AND client_id = @clientId
       GROUP BY month ORDER BY month`,
    )
    .all({ firmId, clientId }) as Record<string, string | number>[];
  const statements = db
    .prepare(
      `SELECT substr(period_start, 1, 7) AS month,
              COUNT(*) AS statement_count,
              SUM(CASE WHEN validation_status = 'passed' THEN 1 ELSE 0 END) AS validated_count
       FROM statements WHERE firm_id = @firmId AND client_id = @clientId
       GROUP BY month`,
    )
    .all({ firmId, clientId }) as Record<string, string | number>[];
  const byMonth = new Map<string, { lineCount: number; income: number; expense: number }>();
  for (const row of months) {
    byMonth.set(String(row.month), {
      lineCount: Number(row.line_count),
      income: Number(row.income_minor),
      expense: Number(row.expense_minor),
    });
  }
  const statementByMonth = new Map<string, { count: number; validated: number }>(
    statements.map((row) => [
      String(row.month),
      { count: Number(row.statement_count), validated: Number(row.validated_count) },
    ]),
  );

  const out: CoverageMonth[] = [];
  const [startYear, startMonth] = String(bounds.first_on).slice(0, 7).split("-").map(Number);
  const [endYear, endMonth] = String(bounds.last_on).slice(0, 7).split("-").map(Number);
  let cursor = startYear * 12 + (startMonth - 1);
  const stop = endYear * 12 + (endMonth - 1);
  while (cursor <= stop) {
    const year = Math.floor(cursor / 12);
    const month = (cursor % 12) + 1;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const ledger = byMonth.get(key);
    const statement = statementByMonth.get(key);
    out.push({
      month: key,
      statementCount: statement?.count ?? 0,
      validatedCount: statement?.validated ?? 0,
      lineCount: ledger?.lineCount ?? 0,
      incomeMinor: ledger?.income ?? 0,
      expenseMinor: ledger?.expense ?? 0,
      missing: !statement || statement.validated === 0,
    });
    cursor += 1;
  }
  return out;
}

export interface ClientRollup {
  clientId: string;
  name: string;
  entityType: string;
  status: string;
  accountCount: number;
  statementCount: number;
  lineCount: number;
  incomeMinor: number;
  expenseMinor: number;
  pendingReview: number;
  failedStatements: number;
  lastOn: string | null;
  coverageBps: number;
}

export function clientRollups(firmId: string, db: Db = getCaDb()): ClientRollup[] {
  const rows = db
    .prepare(
      `SELECT cl.id, cl.name, cl.entity_type, cl.status,
              (SELECT COUNT(*) FROM accounts a WHERE a.client_id = cl.id AND a.firm_id = cl.firm_id) AS account_count,
              (SELECT COUNT(*) FROM statements s WHERE s.client_id = cl.id AND s.firm_id = cl.firm_id) AS statement_count,
              (SELECT COUNT(*) FROM statements s WHERE s.client_id = cl.id AND s.firm_id = cl.firm_id AND s.validation_status = 'failed') AS failed_statements,
              (SELECT COUNT(*) FROM statements s WHERE s.client_id = cl.id AND s.firm_id = cl.firm_id AND s.validation_status = 'passed') AS passed_statements,
              (SELECT COUNT(*) FROM transactions t WHERE t.client_id = cl.id AND t.firm_id = cl.firm_id) AS line_count,
              (SELECT COALESCE(SUM(t.credit_minor), 0) FROM transactions t WHERE t.client_id = cl.id AND t.firm_id = cl.firm_id AND t.is_transfer = 0) AS income_minor,
              (SELECT COALESCE(SUM(t.debit_minor), 0) FROM transactions t WHERE t.client_id = cl.id AND t.firm_id = cl.firm_id AND t.is_transfer = 0) AS expense_minor,
              (SELECT COUNT(*) FROM transactions t WHERE t.client_id = cl.id AND t.firm_id = cl.firm_id AND t.review_status IN ('pending','flagged')) AS pending_review,
              (SELECT MAX(t.posted_on) FROM transactions t WHERE t.client_id = cl.id AND t.firm_id = cl.firm_id) AS last_on
       FROM clients cl WHERE cl.firm_id = @firmId ORDER BY cl.name COLLATE NOCASE`,
    )
    .all({ firmId }) as Record<string, string | number | null>[];
  return rows.map((row) => {
    const statements = Number(row.statement_count);
    const passed = Number(row.passed_statements);
    return {
      clientId: String(row.id),
      name: String(row.name),
      entityType: String(row.entity_type),
      status: String(row.status),
      accountCount: Number(row.account_count),
      statementCount: statements,
      lineCount: Number(row.line_count),
      incomeMinor: Number(row.income_minor),
      expenseMinor: Number(row.expense_minor),
      pendingReview: Number(row.pending_review),
      failedStatements: Number(row.failed_statements),
      lastOn: row.last_on === null ? null : String(row.last_on),
      coverageBps: statements > 0 ? Math.round((passed * 10_000) / statements) : 0,
    };
  });
}

export function largestTransactions(
  firmId: string,
  scope: LedgerScope & { direction?: "debit" | "credit" | null } = {},
  limit = 8,
  db: Db = getCaDb(),
): { id: string; postedOn: string; narration: string; amountMinor: number; isCredit: boolean; merchant: string | null; categoryId: string | null }[] {
  const built = scopeConditions(scope);
  const side = scope.direction === "credit" ? "t.credit_minor" : "t.debit_minor";
  const rows = db
    .prepare(
      `SELECT t.id, t.posted_on, t.narration, t.merchant, t.category_id, ${side} AS amount_minor
       FROM transactions t
       WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND ${side} > 0${built.where}
       ORDER BY ${side} DESC
       LIMIT @limit`,
    )
    .all({ firmId, limit, ...built.values }) as Record<string, string | number | null>[];
  return rows.map((row) => ({
    id: String(row.id),
    postedOn: String(row.posted_on),
    narration: String(row.narration),
    amountMinor: Number(row.amount_minor),
    isCredit: scope.direction === "credit",
    merchant: row.merchant === null ? null : String(row.merchant),
    categoryId: row.category_id === null ? null : String(row.category_id),
  }));
}

/** Category usage, so the categories page can show what a rule actually drives. */
export function categoryUsage(firmId: string, db: Db = getCaDb()): Map<string, { lineCount: number; amountMinor: number }> {
  const rows = db
    .prepare(
      `SELECT category_id AS id, COUNT(*) AS line_count, SUM(debit_minor + credit_minor) AS amount_minor
       FROM transactions WHERE firm_id = @firmId AND category_id IS NOT NULL GROUP BY category_id
       UNION ALL
       SELECT sub_category_id AS id, COUNT(*) AS line_count, SUM(debit_minor + credit_minor) AS amount_minor
       FROM transactions WHERE firm_id = @firmId AND sub_category_id IS NOT NULL GROUP BY sub_category_id`,
    )
    .all({ firmId }) as { id: string; line_count: number; amount_minor: number }[];
  const usage = new Map<string, { lineCount: number; amountMinor: number }>();
  for (const row of rows) {
    const existing = usage.get(row.id) ?? { lineCount: 0, amountMinor: 0 };
    usage.set(row.id, {
      lineCount: existing.lineCount + Number(row.line_count),
      amountMinor: existing.amountMinor + Number(row.amount_minor),
    });
  }
  return usage;
}
