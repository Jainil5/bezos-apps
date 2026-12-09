import { nowIso } from "@/lib/date";
import { minorToMajorString } from "@/lib/money";
import { getCaDb, type Db } from "@/server/ca/connection";
import {
  listStatementTransactions,
  updateStatement,
  recordCaAudit,
} from "@/server/ca/repositories/ledger";
import type { StatementRow, TransactionRow } from "@/server/ca/repositories/ledger";

/**
 * Balance validation.
 *
 * This is the gate the whole product rests on. A statement may only be marked
 * complete when its printed balances agree with its transaction lines, because that
 * is the only evidence that the parser read every row instead of silently dropping
 * one. A failed check is not a warning: it blocks completion.
 */

export type ValidationSeverity = "error" | "warning";

export interface ValidationIssue {
  code: string;
  severity: ValidationSeverity;
  message: string;
  /** Points at the evidence: a transaction id, or a row/page number on the statement. */
  transactionId?: string;
  sourceLine?: number;
  sourcePage?: number;
  expected?: string;
  found?: string;
}

export interface ValidationReport {
  status: "passed" | "failed";
  checkedAt: string;
  currency: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  computedClosingBalanceMinor: number;
  sumDebitMinor: number;
  sumCreditMinor: number;
  lineCount: number;
  /** How many lines carry a printed running balance at all. */
  balanceLineCount: number;
  driftMinor: number;
  issues: ValidationIssue[];
  checks: { code: string; label: string; passed: boolean; detail: string }[];
}

const CHECK_LABELS: Record<string, string> = {
  closing_balance: "Closing balance equals opening + credits − debits",
  running_balance_chain: "Every printed running balance follows from the previous one",
  period_coverage: "All transaction dates fall inside the statement period",
  line_count: "Stored line count matches the statement",
  duplicate_lines: "No two identical lines in one statement",
  zero_amount: "Every line has a non-zero amount on one side",
};

/**
 * Pure: takes the statement header and its rows, returns the report. Nothing is
 * written here, so the same function can be used to preview a re-validation.
 */
export function validateStatement(
  statement: StatementRow,
  transactions: TransactionRow[],
  currency = "INR",
): ValidationReport {
  const issues: ValidationIssue[] = [];
  const sumDebitMinor = transactions.reduce((total, row) => total + row.debit_minor, 0);
  const sumCreditMinor = transactions.reduce((total, row) => total + row.credit_minor, 0);
  const computedClosingBalanceMinor =
    statement.opening_balance_minor + sumCreditMinor - sumDebitMinor;
  /** Positive: the lines come out ahead of the printed figure. Negative: money is missing from the lines. */
  const driftMinor = computedClosingBalanceMinor - statement.closing_balance_minor;

  if (driftMinor !== 0) {
    issues.push({
      code: "closing_balance",
      severity: "error",
      message:
        `Closing balance is off by ${minorToMajorString(Math.abs(driftMinor), currency)} ${currency}. ` +
        (driftMinor < 0
          ? "The stored lines come up short of the printed closing balance — a credit line is probably missing, or a debit was read with the wrong sign."
          : "The stored lines add up to more than the printed closing balance — a debit line is probably missing, or one line was parsed twice."),
      expected: minorToMajorString(statement.closing_balance_minor, currency),
      found: minorToMajorString(computedClosingBalanceMinor, currency),
    });
  }

  /* Running-balance chain: compare each printed balance with the one before it. */
  let balanceLineCount = 0;
  let previous: number | null = null;
  for (const row of transactions) {
    if (row.balance_minor === null) continue;
    balanceLineCount += 1;
    if (previous === null) {
      const implied = statement.opening_balance_minor + row.credit_minor - row.debit_minor;
      if (implied !== row.balance_minor) issues.push(balanceIssue(row, currency, implied));
    } else {
      const implied: number = previous + row.credit_minor - row.debit_minor;
      if (implied !== row.balance_minor) issues.push(balanceIssue(row, currency, implied));
    }
    previous = row.balance_minor;
  }
  if (balanceLineCount === 0) {
    issues.push({
      code: "running_balance_chain",
      severity: "warning",
      message:
        "No running balances were captured for this statement, so only the opening/closing check can run. " +
        "Ask the parser to include the printed balance column — it is what proves no line was dropped.",
    });
  }

  for (const row of transactions) {
    if (row.posted_on < statement.period_start || row.posted_on > statement.period_end) {
      issues.push({
        code: "period_coverage",
        severity: "error",
        message: `Transaction dated ${row.posted_on} falls outside the statement period (${statement.period_start} to ${statement.period_end}).`,
        transactionId: row.id,
        sourceLine: row.source_line ?? undefined,
        sourcePage: row.source_page ?? undefined,
      });
    }
    if (row.debit_minor === 0 && row.credit_minor === 0) {
      issues.push({
        code: "zero_amount",
        severity: "error",
        message: `Line "${row.narration.slice(0, 60)}" has no amount on either side.`,
        transactionId: row.id,
        sourceLine: row.source_line ?? undefined,
        sourcePage: row.source_page ?? undefined,
      });
    }
    if (row.debit_minor > 0 && row.credit_minor > 0) {
      issues.push({
        code: "zero_amount",
        severity: "error",
        message: `Line "${row.narration.slice(0, 60)}" has both a debit and a credit value; the parser split one amount across two columns.`,
        transactionId: row.id,
        sourceLine: row.source_line ?? undefined,
        sourcePage: row.source_page ?? undefined,
      });
    }
  }

  /* Duplicate lines inside one statement: same date, narration and amount. */
  const seen = new Map<string, TransactionRow>();
  for (const row of transactions) {
    const key = [row.posted_on, row.narration.toUpperCase(), row.debit_minor, row.credit_minor].join("|");
    const first = seen.get(key);
    if (first) {
      issues.push({
        code: "duplicate_lines",
        severity: "warning",
        message:
          `Identical line on ${row.posted_on} (${row.narration.slice(0, 50)}) also appears at line ${first.source_line ?? "?"} of this statement. ` +
          "Banks do print repeat UPI failures this way — confirm before deleting.",
        transactionId: row.id,
        sourceLine: row.source_line ?? undefined,
        sourcePage: row.source_page ?? undefined,
      });
    } else {
      seen.set(key, row);
    }
  }

  if (statement.transaction_count !== transactions.length) {
    issues.push({
      code: "line_count",
      severity: "warning",
      message: `This statement was recorded with ${statement.transaction_count} lines but ${transactions.length} are stored.`,
      expected: String(statement.transaction_count),
      found: String(transactions.length),
    });
  }

  const status: ValidationReport["status"] = issues.some((row) => row.severity === "error")
    ? "failed"
    : "passed";

  const checks = Object.entries(CHECK_LABELS).map(([code, label]) => {
    const failing = issues.filter((row) => row.code === code && row.severity === "error");
    const warnings = issues.filter((row) => row.code === code && row.severity === "warning");
    const detail = failing.length > 0
      ? `${failing.length} problem${failing.length === 1 ? "" : "s"}`
      : warnings.length > 0
        ? `${warnings.length} to confirm`
        : code === "running_balance_chain" && balanceLineCount === 0
          ? "not possible without running balances"
          : "ok";
    return { code, label, passed: failing.length === 0, detail };
  });

  return {
    status,
    checkedAt: nowIso(),
    currency,
    openingBalanceMinor: statement.opening_balance_minor,
    closingBalanceMinor: statement.closing_balance_minor,
    computedClosingBalanceMinor,
    sumDebitMinor,
    sumCreditMinor,
    lineCount: transactions.length,
    balanceLineCount,
    driftMinor,
    issues,
    checks,
  };
}

function balanceIssue(
  row: TransactionRow,
  currency: string,
  computed: number,
): ValidationIssue {
  const printed = row.balance_minor ?? 0;
  return {
    code: "running_balance_chain",
    severity: "error",
    message:
      `Running balance breaks at ${row.posted_on} ("${row.narration.slice(0, 50)}"). The printed balance before ` +
      `this line plus this amount gives ${minorToMajorString(computed, currency)}, but the statement prints ` +
      `${minorToMajorString(printed, currency)} — a line between them was probably dropped or read with the wrong sign.`,
    transactionId: row.id,
    sourceLine: row.source_line ?? undefined,
    sourcePage: row.source_page ?? undefined,
    expected: minorToMajorString(computed, currency),
    found: minorToMajorString(printed, currency),
  };
}

/** Runs the checks and persists the verdict on the statement. */
export function validateAndPersist(
  firmId: string,
  statementId: string,
  options: { currency?: string; actorId?: string | null; db?: Db } = {},
): ValidationReport {
  const db = options.db ?? getCaDb();
  const statement = db
    .prepare("SELECT * FROM statements WHERE firm_id = ? AND id = ?")
    .get(firmId, statementId) as StatementRow | undefined;
  if (!statement) throw new Error("Statement not found in this firm");
  const transactions = listStatementTransactions(firmId, statementId, db);
  const report = validateStatement(statement, transactions, options.currency ?? "INR");
  updateStatement(
    firmId,
    statementId,
    {
      validation_status: report.status,
      validation_json: JSON.stringify(report),
      transaction_count: transactions.length,
    },
    db,
  );
  recordCaAudit(
    firmId,
    {
      actorId: options.actorId ?? null,
      action: `statement.validation_${report.status}`,
      entityType: "statement",
      entityId: statementId,
      metadata: { drift_minor: report.driftMinor, issues: report.issues.length },
    },
    db,
  );
  return report;
}

/** A statement is only "complete" when it parsed and validated cleanly. */
export function isStatementComplete(statement: StatementRow): boolean {
  return statement.parse_status === "parsed" && statement.validation_status === "passed";
}

export function readValidationReport(statement: StatementRow): ValidationReport | null {
  if (!statement.validation_json) return null;
  try {
    return JSON.parse(statement.validation_json) as ValidationReport;
  } catch {
    return null;
  }
}

export function validationSummary(report: ValidationReport | null): string {
  if (!report) return "Not validated yet";
  const errors = report.issues.filter((row) => row.severity === "error").length;
  const warnings = report.issues.filter((row) => row.severity === "warning").length;
  if (errors > 0) return `${errors} error${errors === 1 ? "" : "s"}, ${warnings} to confirm`;
  if (warnings > 0) return `Balances match · ${warnings} to confirm`;
  return "Balances match";
}
