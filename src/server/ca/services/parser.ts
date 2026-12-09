import { z } from "zod";
import { parseCsv } from "@/server/services/csv";
import { minorUnitDigits, minorToMajorString } from "@/lib/money";
import { dateOnly } from "@/lib/date";
import { maskAccountNumber, transactionDedupeKey, type TransactionRow } from "@/server/ca/repositories/ledger";

/**
 * The parser contract.
 *
 * CA Assist does not parse PDFs in this app. A parser service (the backend this
 * build is designed for) reads a bank statement and posts the JSON below back. The
 * same shape is produced locally by the CSV importer and the sample importer, which
 * is what makes "assume the parser did its work" true in this repo: every row in the
 * ledger came through this one contract.
 *
 * Non-negotiable fields, because the product's promise is traceability:
 * every transaction keeps its narration, source page/line and raw text.
 */

export const CA_PARSER_NAME = "ca-assist-local-parser";
export const CA_PARSER_VERSION = "0.1.0";

const dateField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected an ISO date (YYYY-MM-DD)");

const amountField = z.union([z.string(), z.number()]);

export const parsedTransactionSchema = z
  .object({
    posted_on: dateField,
    value_on: dateField.optional(),
    /** Many exports leave this blank; an unknown narration is still a real line. */
    narration: z.string().max(600).default(""),
    reference: z.string().max(140).optional(),
    /** Signed: negative = money out. Provide either `amount` or debit/credit. */
    amount: amountField.optional(),
    debit: amountField.optional(),
    credit: amountField.optional(),
    /** Running balance exactly as printed on the statement. */
    balance: amountField.optional(),
    direction: z.enum(["debit", "credit", "self_transfer"]).optional(),
    merchant: z.string().max(140).optional(),
    /** Parser's own guess at a category name; matched against the chart of accounts. */
    category_hint: z.string().max(140).optional(),
    /** 0..1 in the contract; stored as basis points. */
    confidence: z.number().min(0).max(1).optional(),
    source_page: z.number().int().positive().optional(),
    source_line: z.number().int().nonnegative().optional(),
    raw_text: z.string().max(2000).optional(),
  })
  .superRefine((row, ctx) => {
    const hasAmount = row.amount !== undefined;
    const hasSides = row.debit !== undefined || row.credit !== undefined;
    if (!hasAmount && !hasSides) {
      ctx.addIssue({ code: "custom", message: "Provide amount, or debit/credit" });
    }
    if (hasAmount && hasSides) {
      ctx.addIssue({ code: "custom", message: "Use either amount or debit/credit, not both" });
    }
  });

export const parsedStatementSchema = z.object({
  bank_name: z.string().min(2).max(120),
  account_number: z.string().max(34).optional(),
  account_masked: z.string().max(12).optional(),
  account_type: z.enum(["savings", "current", "overdraft", "credit_card", "cash"]).optional(),
  ifsc: z.string().max(16).optional(),
  currency: z.string().length(3).optional(),
  file_name: z.string().max(255).optional(),
  period_start: dateField,
  period_end: dateField,
  opening_balance: amountField,
  closing_balance: amountField,
  parser_name: z.string().max(120).optional(),
  parser_version: z.string().max(40).optional(),
  transactions: z.array(parsedTransactionSchema).min(1).max(20_000),
});

export type ParsedTransaction = z.infer<typeof parsedTransactionSchema>;
export type ParsedStatement = z.infer<typeof parsedStatementSchema>;

/** Shape insertTransaction() wants, minus the fields the repository generates. */
export type NewTransaction = Omit<
  TransactionRow,
  "id" | "firm_id" | "created_at" | "updated_at" | "dedupe_key"
> & { dedupeKey?: string };

export class ParseError extends Error {}

function describeIssues(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "Malformed statement payload";
  return `${first.path.join(".") || "statement"}: ${first.message}`;
}

/**
 * Validate a payload from the parser backend (or an API route) into the contract.
 * Date-range and balance problems are deliberately NOT rejected here — those are
 * findings for the validator, so a bad statement still lands in the ledger where the
 * CA can see and fix it instead of the upload failing with an opaque error.
 */
export function normaliseParsedStatement(raw: unknown): ParsedStatement {
  const result = parsedStatementSchema.safeParse(raw);
  if (!result.success) throw new ParseError(describeIssues(result.error));
  const statement = result.data;
  if (statement.period_end < statement.period_start) {
    throw new ParseError("period_end is before period_start");
  }
  return statement;
}

/* --------------------------------- money --------------------------------- */

/**
 * Bank amounts arrive in every convention at once: "1,234.56", "-500", "500 Dr",
 * "(500)", "₹500.00". This is the only place that reads them. Nothing here uses
 * floating point beyond one division by a power of ten for the decimal part.
 */
export function parseBankAmountToMinor(
  input: string | number,
  currency = "INR",
): { minor: number; sign: 1 | -1 } {
  let raw = String(input).trim();
  if (raw === "" || raw === "-") throw new ParseError(`Empty amount`);
  raw = raw.replace(/[₹$,\s]/g, "");

  let sign: 1 | -1 = 1;
  const trailing = raw.match(/(dr|cr)\.?$/i);
  if (trailing) {
    if (/^dr$/i.test(trailing[1])) sign = -1;
    raw = raw.slice(0, trailing.index ?? 0).trim();
  }
  if (raw.startsWith("(") && raw.endsWith(")")) {
    sign = -1;
    raw = raw.slice(1, -1).trim();
  }
  if (raw.startsWith("+")) raw = raw.slice(1);
  let negative = false;
  if (raw.startsWith("-")) {
    negative = true;
    raw = raw.slice(1);
  }
  if (negative) sign = (sign * -1) as 1 | -1;

  if (!/^\d+(\.\d+)?$/.test(raw)) throw new ParseError(`Unreadable amount "${String(input).trim()}"`);
  const digits = minorUnitDigits(currency);
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > digits) {
    throw new ParseError(`Amount "${String(input).trim()}" has more than ${digits} decimal places`);
  }
  const padded = (fraction + "00").slice(0, digits);
  const minor = Number(whole) * 10 ** digits + Number(padded || 0);
  if (!Number.isSafeInteger(minor)) throw new ParseError("Amount is too large");
  return { minor, sign };
}

export function signedToMinor(input: string | number, currency = "INR"): number {
  const { minor, sign } = parseBankAmountToMinor(input, currency);
  return sign * minor;
}

export function unsignedToMinor(input: string | number | undefined, currency = "INR"): number {
  if (input === undefined) return 0;
  return Math.abs(signedToMinor(input, currency));
}

/* ------------------------------ date formats ----------------------------- */

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** Accepts ISO, DD/MM/YYYY, DD-MM-YYYY, DD-Mon-YYYY, Mon DD YYYY. */
export function normaliseStatementDate(raw: string): string {
  const value = raw.trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const numeric = value.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (numeric) {
    const year = numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3];
    return `${year}-${numeric[2].padStart(2, "0")}-${numeric[1].padStart(2, "0")}`;
  }
  const named = value.match(/^(\d{1,2})[\s\-/]([A-Za-z]{3,})[\s\-/](\d{2,4})$/);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (!month) throw new ParseError(`Unreadable date "${raw}"`);
    const year = named[3].length === 2 ? `20${named[3]}` : named[3];
    return `${year}-${month}-${named[1].padStart(2, "0")}`;
  }
  const us = value.match(/^([A-Za-z]{3,})\s+(\d{1,2}),?\s*(\d{4})$/);
  if (us) {
    const month = MONTHS[us[1].slice(0, 3).toLowerCase()];
    if (!month) throw new ParseError(`Unreadable date "${raw}"`);
    return `${us[3]}-${month}-${us[2].padStart(2, "0")}`;
  }
  throw new ParseError(`Unreadable date "${raw}"`);
}

/* --------------------------- statement -> rows --------------------------- */

export function merchantFromNarration(narration: string, provided?: string): string | null {
  if (provided) return provided.trim().slice(0, 140);
  const tokens = narration
    .toUpperCase()
    .split(/[/|*\s]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 4);
  const noise = /^(UPI|POS|NEFT|RTGS|IMPS|ACH|CRS|DR|CR|TXN|REF|ID|BY|TO|FROM|VIA|PAY|PMT|SAL|INT|CHQ|NREG|SGS|PSP|SLIT|CLG)/;
  const candidate = tokens
    .filter((token) => /[A-Z]{4}/.test(token) && !noise.test(token) && !/^\d+$/.test(token))
    .sort((a, b) => b.length - a.length)[0];
  return candidate ? candidate.slice(0, 140) : null;
}

/**
 * Turns one contract row into a ledger row. Direction comes from the parser when it
 * supplies one, otherwise from which side of the amount columns is populated.
 */
export function parsedTransactionToRow(
  statement: ParsedStatement,
  row: ParsedTransaction,
  index: number,
  ids: { accountId: string; clientId: string },
): NewTransaction {
  const currency = statement.currency ?? "INR";
  let debitMinor = 0;
  let creditMinor = 0;
  if (row.amount !== undefined) {
    const { minor, sign } = parseBankAmountToMinor(row.amount, currency);
    if (sign < 0) debitMinor = minor;
    else creditMinor = minor;
  } else {
    debitMinor = unsignedToMinor(row.debit, currency);
    creditMinor = unsignedToMinor(row.credit, currency);
  }
  const balanceMinor = row.balance === undefined ? null : signedToMinor(row.balance, currency);

  let direction: TransactionRow["direction"];
  if (row.direction) direction = row.direction;
  else if (debitMinor > 0 && creditMinor === 0) direction = "debit";
  else if (creditMinor > 0 && debitMinor === 0) direction = "credit";
  else direction = debitMinor > 0 ? "debit" : "credit";

  const narration = row.narration.replace(/\s+/g, " ").trim().slice(0, 600);
  return {
    client_id: ids.clientId,
    account_id: ids.accountId,
    statement_id: "",
    posted_on: row.posted_on,
    value_on: row.value_on ?? null,
    narration,
    reference: row.reference?.trim() || null,
    debit_minor: debitMinor,
    credit_minor: creditMinor,
    balance_minor: balanceMinor,
    direction,
    category_id: null,
    sub_category_id: null,
    confidence_bps: row.confidence === undefined ? null : Math.round(row.confidence * 10_000),
    review_status: "pending",
    categorised_by: "unset",
    merchant: merchantFromNarration(narration, row.merchant),
    is_transfer: direction === "self_transfer" ? 1 : 0,
    transfer_account_id: null,
    source_page: row.source_page ?? null,
    source_line: row.source_line ?? index + 1,
    raw_text: (row.raw_text ?? narration).slice(0, 2000),
    rule_id: null,
    dedupeKey: transactionDedupeKey({
      posted_on: row.posted_on,
      narration,
      debit_minor: debitMinor,
      credit_minor: creditMinor,
      reference: row.reference,
    }),
  };
}

export function statementPeriod(rows: { posted_on: string }[]): { start: string; end: string } {
  let start = rows[0]?.posted_on ?? dateOnly(new Date().toISOString());
  let end = start;
  for (const row of rows) {
    if (row.posted_on < start) start = row.posted_on;
    if (row.posted_on > end) end = row.posted_on;
  }
  return { start, end };
}

/* ------------------------------ CSV importer ----------------------------- */

const COLUMN_ALIASES: Record<string, string[]> = {
  posted_on: ["posted date", "date", "transaction date", "txn date", "value date", "posting date", "datedeposit"],
  narration: ["narration", "description", "details", "remarks", "particulars", "transaction remarks", "chq no/description"],
  reference: ["chq no", "cheque no", "reference", "ref no", "utr", "transaction id", "txn id", "reference number"],
  amount: ["withdrawal amount (rs.)", "amount", "amt", "transaction amount"],
  debit: ["withdrawal amount", "debit", "dr", "withdrawal amt"],
  credit: ["deposit amount", "credit", "cr", "deposit amt"],
  balance: ["closing balance", "balance", "running balance", "balance amount"],
  value_on: ["value dt", "valuedate"],
};

function headerKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

export interface CsvColumnMap {
  index: Record<string, number>;
  missing: string[];
}

/**
 * Header names differ per bank, so match loosely. `missing` lists what could not be
 * found; the importer refuses to guess rather than writing nonsense.
 */
export function detectCsvColumns(headers: string[]): CsvColumnMap {
  const normalised = headers.map(headerKey);
  const index: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    const found = aliases
      .map((alias) => normalised.findIndex((header) => header === alias || header.includes(alias)))
      .find((position) => position >= 0);
    if (found !== undefined) index[field] = found;
  }
  const missing: string[] = [];
  if (index.posted_on === undefined) missing.push("date");
  if (index.narration === undefined) missing.push("narration");
  const hasAmounts = index.amount !== undefined || index.debit !== undefined || index.credit !== undefined;
  if (!hasAmounts) missing.push("amount");
  /*
   * "Withdrawal Amt" reads as both an amount column and a debit column. When a file has
   * separate debit and credit columns the pair wins, otherwise a withdrawal would be
   * imported as a receipt.
   */
  if (index.debit !== undefined && index.credit !== undefined && (index.amount === index.debit || index.amount === index.credit)) {
    delete index.amount;
  }
  return { index, missing };
}

export function isStatementHeader(headers: string[]): boolean {
  return detectCsvColumns(headers).missing.length === 0;
}

export interface CsvStatementOptions {
  fileName?: string;
  bankName?: string;
  accountNumber?: string | null;
  currency?: string;
}

/**
 * Reads a bank CSV export into the parser contract. Opening and closing balances come
 * from the printed running balance when the file has one, so the validator still has
 * a real figure to check the period against.
 */
export function parseStatementCsv(csvText: string, options: CsvStatementOptions = {}): ParsedStatement {
  const rows = parseCsv(csvText);
  if (rows.length < 2) throw new ParseError("The CSV has no data rows");
  let headerRow = -1;
  let columns: CsvColumnMap | null = null;
  for (let position = 0; position < Math.min(rows.length, 10); position += 1) {
    const candidate = detectCsvColumns(rows[position].map((cell) => cell.trim()));
    if (candidate.missing.length === 0) {
      headerRow = position;
      columns = candidate;
      break;
    }
  }
  if (!columns) {
    const nearest = detectCsvColumns(rows[0].map((cell) => cell.trim()));
    throw new ParseError(
      nearest.missing.length > 0 && nearest.missing.length < 3
        ? `This CSV is missing a ${nearest.missing.join(" and ")} column`
        : "Could not find date, narration and amount columns in this CSV",
    );
  }

  const currency = options.currency ?? "INR";
  const headerLength = rows[headerRow].length;
  /* Columns whose content is a number, and so the ones a stray comma can split. */
  const splittable = [columns.index.reference, columns.index.amount, columns.index.debit, columns.index.credit, columns.index.balance]
    .filter((position): position is number => position !== undefined && position >= 0)
    .sort((a, b) => b - a);
  const transactions: ParsedTransaction[] = [];
  let rowNumber = 0;
  for (const raw of rows.slice(headerRow + 1)) {
    rowNumber += 1;
    const cells = alignCells(
      raw.map((cell) => cell.trim()),
      headerLength,
      splittable,
      columns,
      currency,
    );
    const date = cellAt(cells, columns.index.posted_on);
    const narration = cellAt(cells, columns.index.narration);
    if (!date) continue;
    let postedOn: string;
    try {
      postedOn = normaliseStatementDate(date);
    } catch {
      throw new ParseError(`Row ${headerRow + rowNumber + 1}: could not read the date "${date}"`);
    }
    const amount = cellAt(cells, columns.index.amount);
    const debit = cellAt(cells, columns.index.debit);
    const credit = cellAt(cells, columns.index.credit);
    if (!amount && !debit && !credit) continue;
    const balance = cellAt(cells, columns.index.balance);
    const reference = cellAt(cells, columns.index.reference);
    const valueOn = cellAt(cells, columns.index.value_on);
    transactions.push({
      posted_on: postedOn,
      narration,
      ...(valueOn ? { value_on: normaliseStatementDate(valueOn) } : {}),
      ...(reference ? { reference } : {}),
      ...(amount ? { amount } : { ...(debit ? { debit } : {}), ...(credit ? { credit } : {}) }),
      ...(balance ? { balance } : {}),
      source_line: rowNumber,
      raw_text: raw.join(",").slice(0, 2000),
    });
  }
  if (transactions.length === 0) throw new ParseError("No transaction rows could be read from this CSV");

  const period = statementPeriod(transactions);
  const first = transactions[0];
  const last = transactions[transactions.length - 1];
  const totalDelta = deltaSum(transactions, currency);
  const closingMinor = last.balance !== undefined
    ? signedToMinor(last.balance, currency)
    : totalDelta;
  const openingMinor = first.balance !== undefined
    ? signedToMinor(first.balance, currency) - deltaOf(first, currency)
    : closingMinor - totalDelta;

  return {
    bank_name: options.bankName ?? "Imported account",
    ...(options.accountNumber ? { account_number: options.accountNumber } : {}),
    currency,
    file_name: options.fileName ?? "statement.csv",
    period_start: period.start,
    period_end: period.end,
    opening_balance: minorToMajorString(openingMinor, currency),
    closing_balance: minorToMajorString(closingMinor, currency),
    parser_name: CA_PARSER_NAME,
    parser_version: CA_PARSER_VERSION,
    transactions,
  };
}

function deltaSum(rows: ParsedTransaction[], currency: string): number {
  return rows.reduce((total, row) => total + deltaOf(row, currency), 0);
}

function deltaOf(row: ParsedTransaction, currency: string): number {
  if (row.amount !== undefined) return signedToMinor(row.amount, currency);
  return unsignedToMinor(row.credit, currency) - unsignedToMinor(row.debit, currency);
}

function cellAt(cells: string[], index: number | undefined): string {
  if (index === undefined) return "";
  return (cells[index] ?? "").trim();
}

function readsAsAmount(value: string, currency: string): boolean {
  if (value === "") return true;
  try {
    parseBankAmountToMinor(value, currency);
    return true;
  } catch {
    return false;
  }
}

/**
 * Bank exports frequently print 10,05,000.50 without quoting the cell, so one amount
 * arrives as three columns and the row is wider than the header. The extra cells are
 * merged back into whichever numeric column makes the row readable again; a row that
 * cannot be reconciled is left alone and rejected downstream rather than guessed at.
 */
function alignCells(
  cells: string[],
  headerLength: number,
  splittable: number[],
  columns: CsvColumnMap,
  currency: string,
): string[] {
  const extra = cells.length - headerLength;
  if (extra <= 0 || headerLength <= 0) return cells;
  for (const column of splittable) {
    if (column < 0 || column + extra >= cells.length) continue;
    const merged = [
      ...cells.slice(0, column),
      cells.slice(column, column + extra + 1).join(","),
      ...cells.slice(column + extra + 1),
    ];
    const numeric = [columns.index.amount, columns.index.debit, columns.index.credit, columns.index.balance];
    const usable = numeric.every((index) => index === undefined || readsAsAmount(merged[index] ?? "", currency));
    if (usable) return merged;
  }
  return cells;
}

/* ------------------------------ sample importer -------------------------- */

/**
 * Used by the demo seeder to state where a synthetic statement came from. Keeps the
 * source column honest: "sample" rows are never labelled "parser".
 */
export function sampleStatementSource(): { source: "sample"; parserName: string; parserVersion: string } {
  return { source: "sample", parserName: `${CA_PARSER_NAME}-fixture`, parserVersion: CA_PARSER_VERSION };
}

export function maskedAccountOf(statement: ParsedStatement): string | null {
  return maskAccountNumber(statement.account_masked ?? statement.account_number ?? null);
}
