import { caMoney } from "@/lib/ca-display";
import { todayDateString } from "@/lib/date";
import { getCaDb, type Db } from "@/server/ca/connection";
import { insertAgentQuery, listAgentQueries, listCategories } from "@/server/ca/repositories/ledger";
import type { AgentQueryRow } from "@/server/ca/repositories/ledger";

/**
 * Ask AI.
 *
 * The rule that makes this product defensible: the model never adds up transactions.
 * A question is translated into one parameterised SQL statement over the ledger, SQLite
 * does the arithmetic, and the answer shows the statement and the rows it returned.
 *
 * In this build the translation step is a deterministic intent engine — no external
 * model is called, and the UI says so. When the agent API is connected it replaces only
 * `classify()`; the intent handlers, the SQL templates and the "show your work" output
 * stay, because that is what keeps a generated answer checkable. See api-setup.md.
 */

export type AgentIntent =
  | "income_vs_expense"
  | "income_total"
  | "expense_total"
  | "expense_breakdown"
  | "category_total"
  | "merchant_total"
  | "monthly_trend"
  | "largest_transactions"
  | "transfers"
  | "duplicates"
  | "review_queue"
  | "balance_status"
  | "coverage_gap"
  | "greeting"
  | "unsupported";

export interface DateRange {
  from: string;
  to: string;
  label: string;
}

export interface AgentResult {
  id: string;
  question: string;
  intent: AgentIntent;
  status: "answered" | "unsupported" | "error";
  headline: string;
  explanation: string;
  range: DateRange | null;
  sql: string;
  params: Record<string, unknown>;
  columns: string[];
  rows: Record<string, string | number | null>[];
  caveats: string[];
  suggestions: string[];
  askedAt: string;
}

const EXAMPLES = [
  "Total expenses last month",
  "Biggest expense category this financial year",
  "How much did I pay Zomato?",
  "Show self transfers in April",
  "What still needs review?",
  "Month-wise income and expense",
];

/* ------------------------------- date ranges ------------------------------ */

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function endOfMonth(year: number, month: number): string {
  return `${monthKey(year, month)}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, "0")}`;
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** Financial year containing a date: April–March, the frame a CA works in. */
export function financialYearOf(date: string): { start: string; end: string; label: string } {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return {
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
    label: `FY ${String(startYear).slice(2)}-${String(startYear + 1).slice(2)}`,
  };
}

/**
 * Reads a period out of the question. Defaults to the current financial year, which is
 * stated back in the answer so nobody misreads a total as "all time".
 */
export function parseDateRange(question: string, today = todayDateString("Asia/Kolkata")): DateRange {
  const text = question.toLowerCase();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  const named = MONTH_NAMES.findIndex((name) => text.includes(name));
  const yearMention = text.match(/20\d{2}/)?.[1];

  if (named >= 0) {
    const targetYear = yearMention ? Number(yearMention) : month <= named + 1 ? year : year;
    return {
      from: `${monthKey(targetYear, named + 1)}-01`,
      to: endOfMonth(targetYear, named + 1),
      label: `${MONTH_NAMES[named]} ${targetYear}`,
    };
  }

  const lastMonths = text.match(/last\s+(\d+)\s+months?/);
  if (lastMonths) {
    const count = Math.min(36, Math.max(1, Number(lastMonths[1])));
    const start = shiftMonth(year, month, -(count - 1));
    return {
      from: `${monthKey(start.year, start.month)}-01`,
      to: endOfMonth(year, month),
      label: `last ${count} months`,
    };
  }
  if (/\bthis month\b|\bcurrent month\b|\bmonth to date\b|\bmtd\b/.test(text)) {
    return { from: `${monthKey(year, month)}-01`, to: endOfMonth(year, month), label: "this month" };
  }
  if (/\blast month\b|\bprevious month\b/.test(text)) {
    const prior = shiftMonth(year, month, -1);
    return {
      from: `${monthKey(prior.year, prior.month)}-01`,
      to: endOfMonth(prior.year, prior.month),
      label: `${MONTH_NAMES[prior.month - 1]} ${prior.year}`,
    };
  }
  if (/\bthis quarter\b|\bcurrent quarter\b|\bqtd\b/.test(text)) {
    const quarterStart = Math.floor((month - 1) / 3) * 3 + 1;
    return {
      from: `${monthKey(year, quarterStart)}-01`,
      to: endOfMonth(year, quarterStart + 2),
      label: `Q${Math.floor((month - 1) / 3) + 1} ${year}`,
    };
  }
  if (/\bthis year\b|\bcalendar year\b|\byear to date\b/.test(text)) {
    return { from: `${year}-01-01`, to: `${year}-12-31`, label: `calendar ${year}` };
  }
  const fy = text.match(/f\.?y\.?\s?(\d{4})\s?[-/]?\s?(\d{2,4})?/);
  if (fy) {
    const startYear = Number(fy[1]);
    return {
      from: `${startYear}-04-01`,
      to: `${startYear + 1}-03-31`,
      label: `FY ${String(startYear).slice(2)}-${String(startYear + 1).slice(2)}`,
    };
  }
  if (/\bthis financial year\b|\bcurrent fy\b|\bthis fy\b/.test(text)) {
    const span = financialYearOf(today);
    return { from: span.start, to: span.end, label: span.label };
  }
  if (yearMention) {
    const target = Number(yearMention);
    return { from: `${target}-04-01`, to: `${target + 1}-03-31`, label: `FY ${String(target).slice(2)}-${String(target + 1).slice(2)}` };
  }
  const span = financialYearOf(today);
  return { from: span.start, to: span.end, label: `${span.label} (default: current financial year)` };
}

/* -------------------------------- classify -------------------------------- */

interface Classification {
  intent: AgentIntent;
  needle?: string;
}

/** Words that name a period or a question, never the thing being asked about. */
const NEEDLE_STOP =
  /\b(this|that|these|those|the|last|next|current|total|all|much|any|of|in|on|to|for|from|with|my|our|is|are|was|were|do|does|did|i|we|it|year|years|month|months|quarter|weeks|week|today|fy|financial)\b/g;

function stripNeedle(text: string): string | undefined {
  const match = text.match(
    /\b(?:spent on|spend on|spending on|paid to|paid for|paid|pay to|pay for|pay|pays|paying|bought|bought from|purchases?|on|for|to)\s+([a-z][a-z0-9 &.'/ -]{2,40})/,
  );
  if (!match) return undefined;
  const candidate = match[1]
    .replace(/[?.!,;]+/g, " ")
    .replace(NEEDLE_STOP, " ")
    .replace(/\s+/g, " ")
    .trim();
  return candidate.length >= 3 ? candidate : undefined;
}

/**
 * Keyword classification, most specific first. Ambiguity is resolved by asking the
 * ledger, not by guessing: an unclear question returns "unsupported" with examples.
 * So does anything about the future — this engine reads recorded transactions, it does
 * not forecast, and pretending otherwise is how a CA ends up quoting a made-up number.
 */
const FORECAST =
  /\b(predict|forecast|projection|projected|budget|estimate|should|advise|recommend)\b|\bwill (i|we|my|the|it)\b|\bnext (year|quarter|month|fiscal year)\b|\bgoing to\b/;

const EXPENSE_WORDS = /\b(expenses?|spent|spending|paying|outflow|cost|costs|bills?|payout)\b/;
const INCOME_WORDS = /\b(income|receipts?|sales|revenue|deposits?|collections?|turned over|came in|earnings?)\b/;

export function classify(question: string): Classification {
  const text = question.toLowerCase().trim();
  if (/^(hi|hello|hey|namaste|good (morning|evening|afternoon))\b/.test(text)) return { intent: "greeting" };
  if (/\b(thank|thanks)\b/.test(text)) return { intent: "greeting" };
  if (FORECAST.test(text)) return { intent: "unsupported" };
  if (/\bduplicat|same entry|twice|posted twice/.test(text)) return { intent: "duplicates" };
  if (/\breview|unclassified|not classified|uncategoris|uncategoriz|pending\b|flag/.test(text)) return { intent: "review_queue" };
  if (/\btransfer|own account|self transfer|between (my|the) (own )?accounts|cash withdrawal/.test(text)) return { intent: "transfers" };
  if (/\bgap|missing month|which months? (are )?missing|coverage|not uploaded|for (which|what) period/.test(text)) return { intent: "coverage_gap" };
  if (/\bbalance\b|closing balance|how much (is )?(left|in the)/.test(text)) return { intent: "balance_status" };
  if (/\bmonth[- ]?wise\b|\bmonthly\b|\btrend\b|\bcash flow\b|\bcashflow\b|per month|which month/.test(text)) return { intent: "monthly_trend" };
  if (/\bbiggest\b|\blargest\b|\bhighest\b|\btop \d*\b/.test(text)) {
    if (/\bincome|receipt|credit|deposit/.test(text)) return { intent: "largest_transactions", needle: "credit" };
    return { intent: "largest_transactions", needle: "debit" };
  }

  /*
   * A named payee ("how much did I pay swiggy?") is a merchant question: the answer is
   * the raw lines matched on narration, because the books may not have classified the
   * line yet. A named book head ("what did I spend on rent?") is a category question.
   */
  const needle = stripNeedle(text);
  if (needle && /\b(paid|pay|pays|paying|payee|vendor|supplier|merchant|bought)\b/.test(text)) {
    return { intent: "merchant_total", needle };
  }
  if (/\bpaid to\b|\bvendor\b|\bsupplier\b|\bmerchant\b|\bpayee\b|who (did (i|we) pay|was paid)/.test(text)) {
    return { intent: "merchant_total", needle };
  }
  if (/\bwhere.*(money|income|receipt).*(go|come)|category[- ]wise|by category|\bbreakdown\b|\bsplit\b|\bheads?\b/.test(text)) {
    return { intent: "expense_breakdown" };
  }
  if (INCOME_WORDS.test(text) && /\b(total|how much|sum|earned|received|came in|generated|till now|so far)\b/.test(text)) {
    return { intent: "income_total" };
  }
  if (/\b(profit|loss|net|surplus|deficit|income and expense|income vs expense|earn vs spend)\b/.test(text)) {
    return { intent: "income_vs_expense" };
  }
  if (EXPENSE_WORDS.test(text)) {
    return needle ? { intent: "category_total", needle } : { intent: "expense_total" };
  }
  if (needle) return { intent: "category_total", needle };
  if (INCOME_WORDS.test(text)) return { intent: "income_total" };
  if (/\bhow much\b/.test(text)) return { intent: "income_vs_expense" };
  return { intent: "unsupported" };
}

/* --------------------------------- engine --------------------------------- */

interface Prepared {
  sql: string;
  params: Record<string, unknown>;
}

function scopeSql(clientId?: string | null): string {
  return clientId ? " AND t.client_id = @clientId" : "";
}

function run(db: Db, prepared: Prepared): Record<string, string | number | null>[] {
  const statement = db.prepare(prepared.sql);
  return statement.all(prepared.params) as Record<string, string | number | null>[];
}

export interface AskInput {
  firmId: string;
  question: string;
  clientId?: string | null;
  actorId?: string | null;
  currency?: string;
  scopeLabel?: string;
  /** "As of" date for reading a period out of the question; defaults to today in IST. */
  today?: string;
  db?: Db;
}

export function askAgent(input: AskInput): AgentResult {
  const db = input.db ?? getCaDb();
  const question = input.question.trim();
  const range = parseDateRange(question, input.today);
  const { intent, needle } = classify(question);
  const currency = input.currency ?? "INR";
  const base = {
    firmId: input.firmId,
    from: range.from,
    to: range.to,
    clientId: input.clientId ?? null,
  };

  const answer = (
    over: Partial<AgentResult> & { headline: string; explanation: string },
  ): AgentResult => ({
    id: "",
    question,
    intent: over.intent ?? intent,
    status: over.status ?? "answered",
    headline: over.headline,
    explanation: over.explanation,
    range,
    sql: over.sql ?? "",
    params: over.params ?? base,
    columns: over.columns ?? [],
    rows: over.rows ?? [],
    caveats: over.caveats ?? [],
    suggestions: over.suggestions ?? [],
    askedAt: new Date().toISOString(),
  });

  if (question.length < 3) {
    return persist(input, answer({
      intent: "unsupported",
      status: "unsupported",
      headline: "Ask something about the ledger",
      explanation: "Type a question about money in, money out, a category, a merchant, or a period.",
      sql: "",
      caveats: [],
      suggestions: EXAMPLES,
    }));
  }

  try {
    switch (intent) {
      case "greeting": {
        return persist(input, answer({
          headline: "Ready when you are",
          explanation: "I answer from the ledger itself. Every figure below links to the statement lines that produced it.",
          sql: "",
          suggestions: EXAMPLES,
        }));
      }

      case "income_vs_expense": {
        const prepared: Prepared = {
          sql: `SELECT
                    COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.credit_minor ELSE 0 END), 0) AS income_minor,
                    COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.debit_minor  ELSE 0 END), 0) AS expense_minor,
                    COALESCE(SUM(CASE WHEN t.is_transfer = 1 THEN 1 ELSE 0 END), 0) AS transfer_lines
                  FROM transactions t
                  WHERE t.firm_id = @firmId AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}`,
          params: base,
        };
        const rows = run(db, prepared);
        const income = Number(rows[0]?.income_minor ?? 0);
        const expense = Number(rows[0]?.expense_minor ?? 0);
        const transfers = Number(rows[0]?.transfer_lines ?? 0);
        return persist(input, answer({
          headline: `Income ${caMoney(income, currency)}, expense ${caMoney(expense, currency)}, net ${caMoney(income - expense, currency)} for ${range.label}`,
          explanation: `Summed from ${transfers > 0 ? `${transfers} transfer lines excluded; ` : ""}the ledger's credit and debit columns directly.`,
          sql: prepared.sql,
          params: prepared.params,
          columns: ["income_minor", "expense_minor", "transfer_lines"],
          rows,
          caveats: transfers > 0
            ? [`${transfers} own-account transfer lines were excluded so they do not inflate either side.`]
            : [],
        }));
      }

      case "income_total": {
        const prepared: Prepared = {
          sql: `SELECT substr(t.posted_on, 1, 7) AS month,
                       SUM(t.credit_minor) AS income_minor,
                       COUNT(*) AS lines
                  FROM transactions t
                 WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.credit_minor > 0
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 GROUP BY month ORDER BY month`,
          params: base,
        };
        const rows = run(db, prepared);
        const total = rows.reduce((sum, row) => sum + Number(row.income_minor), 0);
        return persist(input, answer({
          headline: `Income received: ${caMoney(total, currency)} across ${rows.length} month${rows.length === 1 ? "" : "s"} in ${range.label}`,
          explanation: "Credits only, with own-account transfers excluded.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["month", "income_minor", "lines"],
          rows,
        }));
      }

      case "expense_total": {
        const prepared: Prepared = {
          sql: `SELECT substr(t.posted_on, 1, 7) AS month,
                       SUM(t.debit_minor) AS expense_minor,
                       COUNT(*) AS lines
                  FROM transactions t
                 WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.debit_minor > 0
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 GROUP BY month ORDER BY month`,
          params: base,
        };
        const rows = run(db, prepared);
        const total = rows.reduce((sum, row) => sum + Number(row.expense_minor), 0);
        const uncategorised = run(db, {
          sql: `SELECT COUNT(*) AS lines, COALESCE(SUM(t.debit_minor), 0) AS expense_minor
                  FROM transactions t
                 WHERE t.firm_id = @firmId AND t.category_id IS NULL AND t.is_transfer = 0
                   AND t.debit_minor > 0 AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}`,
          params: base,
        })[0];
        return persist(input, answer({
          headline: `Money out: ${caMoney(total, currency)} in ${range.label}`,
          explanation: "Debits only, transfers excluded. Split by month below.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["month", "expense_minor", "lines"],
          rows,
          caveats: Number(uncategorised?.lines ?? 0) > 0
            ? [`${uncategorised?.lines} of these lines are still uncategorised (${caMoney(Number(uncategorised?.expense_minor ?? 0), currency)}) — review them before relying on a category split.`]
            : [],
        }));
      }

      case "expense_breakdown": {
        const prepared: Prepared = {
          sql: `SELECT c.name AS category,
                       SUM(t.debit_minor) AS amount_minor,
                       COUNT(*) AS lines,
                       MAX(t.posted_on) AS last_on
                  FROM transactions t
                  JOIN categories c ON c.id = t.category_id
                 WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.debit_minor > 0
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 GROUP BY c.name
                 ORDER BY amount_minor DESC
                 LIMIT 15`,
          params: base,
        };
        const rows = run(db, prepared);
        const top = rows[0];
        const total = rows.reduce((sum, row) => sum + Number(row.amount_minor), 0);
        return persist(input, answer({
          headline: top
            ? `Largest expense head is ${top.category} at ${caMoney(Number(top.amount_minor), currency)} of ${caMoney(total, currency)} categorised spend`
            : `No categorised expenses in ${range.label}`,
          explanation: "Grouped by the chart of accounts, so each row is a book head you can trace.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["category", "amount_minor", "lines", "last_on"],
          rows,
        }));
      }

      case "category_total": {
        const match = findCategoryByName(db, input.firmId, needle ?? "");
        if (!match) {
          return persist(input, answer({
            intent: "unsupported",
            status: "unsupported",
            headline: `I could not find "${needle}" in this firm's chart of accounts`,
            explanation: "Ask about a category that exists here, or name a merchant instead.",
            sql: "",
            suggestions: EXAMPLES,
          }));
        }
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.debit_minor, t.credit_minor, t.id AS transaction_id
                  FROM transactions t
                 WHERE t.firm_id = @firmId
                   AND (t.category_id = @categoryId OR t.sub_category_id = @categoryId)
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY t.posted_on DESC
                 LIMIT 40`,
          params: { ...base, categoryId: match.id },
        };
        const rows = run(db, prepared);
        const totals = run(db, {
          sql: `SELECT COALESCE(SUM(t.debit_minor), 0) AS debit_minor,
                       COALESCE(SUM(t.credit_minor), 0) AS credit_minor
                  FROM transactions t
                 WHERE t.firm_id = @firmId
                   AND (t.category_id = @categoryId OR t.sub_category_id = @categoryId)
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}`,
          params: { ...base, categoryId: match.id },
        })[0];
        const amount = Number(totals?.debit_minor ?? 0) || Number(totals?.credit_minor ?? 0);
        return persist(input, answer({
          headline: `${match.name}: ${caMoney(amount, currency)} in ${range.label}`,
          explanation: rows.length > 40 || rows.length === 40
            ? "Showing the 40 most recent lines behind that total."
            : "Every line behind the total, in date order.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "debit_minor", "credit_minor", "transaction_id"],
          rows,
        }));
      }

      case "merchant_total": {
        const term = (needle ?? "").trim();
        if (term.length < 3) {
          return persist(input, answer({
            intent: "unsupported",
            status: "unsupported",
            headline: "Which merchant?",
            explanation: "Name the payee, for example: how much did I pay Acme Logistics?",
            sql: "",
            suggestions: EXAMPLES,
          }));
        }
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.debit_minor, t.id AS transaction_id, a.bank_name, a.account_masked
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                 WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.debit_minor > 0
                   AND (upper(t.narration) LIKE @like OR upper(COALESCE(t.merchant, '')) LIKE @like)
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY t.posted_on DESC
                 LIMIT 40`,
          params: { ...base, like: `%${term.toUpperCase()}%` },
        };
        const rows = run(db, prepared);
        const total = rows.reduce((sum, row) => sum + Number(row.debit_minor), 0);
        return persist(input, answer({
          headline: rows.length === 0
            ? `No payments matching "${term}" in ${range.label}`
            : `${caMoney(total, currency)} to ${rows.length} matching lines for "${term}" in ${range.label}`,
          explanation: "Matched on narration and merchant text; the exact rows are listed so the total can be checked line by line.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "debit_minor", "bank_name", "account_masked", "transaction_id"],
          rows,
          caveats: rows.length === 40 ? ["Limited to the 40 most recent matches; narrow the period for a complete list."] : [],
        }));
      }

      case "monthly_trend": {
        const prepared: Prepared = {
          sql: `SELECT substr(t.posted_on, 1, 7) AS month,
                       COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.credit_minor ELSE 0 END), 0) AS income_minor,
                       COALESCE(SUM(CASE WHEN t.is_transfer = 0 THEN t.debit_minor  ELSE 0 END), 0) AS expense_minor,
                       COUNT(*) AS lines
                  FROM transactions t
                 WHERE t.firm_id = @firmId AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 GROUP BY month ORDER BY month`,
          params: base,
        };
        const rows = run(db, prepared);
        const best = [...rows].sort((a, b) => Number(b.income_minor) - Number(a.income_minor))[0];
        return persist(input, answer({
          headline: rows.length === 0
            ? `No ledger lines in ${range.label}`
            : `${rows.length} months of data${best ? `, strongest income month ${best.month} at ${caMoney(Number(best.income_minor), currency)}` : ""}`,
          explanation: "Month buckets from the posted date. Empty months inside the period are absent, not zero.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["month", "income_minor", "expense_minor", "lines"],
          rows,
        }));
      }

      case "largest_transactions": {
        const side = needle === "credit" ? "credit_minor" : "debit_minor";
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.${side} AS amount_minor, c.name AS category,
                       a.bank_name, a.account_masked, t.id AS transaction_id
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                  LEFT JOIN categories c ON c.id = t.category_id
                 WHERE t.firm_id = @firmId AND t.is_transfer = 0 AND t.${side} > 0
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY t.${side} DESC
                 LIMIT 10`,
          params: base,
        };
        const rows = run(db, prepared);
        return persist(input, answer({
          headline: rows.length === 0
            ? `No ${needle === "credit" ? "credits" : "debits"} in ${range.label}`
            : `Largest ${needle === "credit" ? "receipts" : "payments"}: ${rows[0].narration} at ${caMoney(Number(rows[0].amount_minor), currency)} on ${rows[0].posted_on}`,
          explanation: "Ranked on the stored amount, so a large unreviewed line shows up here rather than hiding in a total.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "amount_minor", "category", "bank_name", "transaction_id"],
          rows,
        }));
      }

      case "transfers": {
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.debit_minor, t.credit_minor, a.bank_name, a.account_masked
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                 WHERE t.firm_id = @firmId AND t.is_transfer = 1
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY t.posted_on DESC
                 LIMIT 60`,
          params: base,
        };
        const rows = run(db, prepared);
        const out = rows.reduce((sum, row) => sum + Number(row.debit_minor), 0);
        const inn = rows.reduce((sum, row) => sum + Number(row.credit_minor), 0);
        return persist(input, answer({
          headline: `${rows.length} own-account transfer lines in ${range.label}: ${caMoney(out, currency)} out, ${caMoney(inn, currency)} in`,
          explanation: "These are excluded from income and expense totals on every screen in CA Assist.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "debit_minor", "credit_minor", "bank_name", "account_masked"],
          rows,
          caveats: Math.abs(out - inn) > 0
            ? ["Money out and money in do not match, which is normal when transfers span two statements in different periods."]
            : [],
        }));
      }

      case "duplicates": {
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.debit_minor, t.credit_minor, COUNT(*) AS occurrences,
                       GROUP_CONCAT(t.id) AS transaction_ids
                  FROM transactions t
                 WHERE t.firm_id = @firmId AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 GROUP BY t.posted_on, upper(t.narration), t.debit_minor, t.credit_minor
                HAVING COUNT(*) > 1
                 ORDER BY occurrences DESC
                 LIMIT 25`,
          params: base,
        };
        const rows = run(db, prepared);
        return persist(input, answer({
          headline: rows.length === 0
            ? `No repeated lines found in ${range.label}`
            : `${rows.length} line${rows.length === 1 ? "" : "s"} appear more than once in ${range.label}`,
          explanation: "Grouped on date, narration and amount. Banks genuinely print some repeats — a failed UPI retry, for example — so these are shown for confirmation, never auto-deleted.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "debit_minor", "credit_minor", "occurrences"],
          rows,
        }));
      }

      case "review_queue": {
        const prepared: Prepared = {
          sql: `SELECT t.posted_on, t.narration, t.debit_minor, t.credit_minor, t.confidence_bps,
                       t.review_status, c.name AS category, a.bank_name, t.id AS transaction_id
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                  LEFT JOIN categories c ON c.id = t.category_id
                 WHERE t.firm_id = @firmId
                   AND (t.review_status IN ('pending', 'flagged') OR t.category_id IS NULL)
                   AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY t.confidence_bps ASC, t.posted_on DESC
                 LIMIT 30`,
          params: base,
        };
        const rows = run(db, prepared);
        const value = rows.reduce((sum, row) => sum + Number(row.debit_minor) + Number(row.credit_minor), 0);
        return persist(input, answer({
          headline: rows.length === 0
            ? `Nothing waiting for review in ${range.label}`
            : `${rows.length} lines waiting, worth ${caMoney(value, currency)} in ${range.label}`,
          explanation: "Sorted by lowest confidence first, because those are the guesses most likely to be wrong.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["posted_on", "narration", "debit_minor", "credit_minor", "confidence_bps", "review_status", "category"],
          rows,
        }));
      }

      case "balance_status": {
        const prepared: Prepared = {
          sql: `SELECT a.bank_name, a.account_masked, s.period_end, s.closing_balance_minor,
                       s.validation_status, s.id AS statement_id
                  FROM statements s
                  JOIN accounts a ON a.id = s.account_id
                 WHERE s.firm_id = @firmId${input.clientId ? " AND s.client_id = @clientId" : ""}
                   AND s.period_start <= @to
                 ORDER BY s.period_end DESC
                 LIMIT 12`,
          params: base,
        };
        const rows = run(db, prepared);
        const latest = new Map<string, Record<string, string | number | null>>();
        for (const row of rows) {
          const key = `${row.bank_name}-${row.account_masked}`;
          if (!latest.has(key)) latest.set(key, row);
        }
        const total = [...latest.values()].reduce(
          (sum, row) => sum + Number(row.closing_balance_minor ?? 0),
          0,
        );
        const unvalidated = [...latest.values()].filter((row) => row.validation_status !== "passed").length;
        return persist(input, answer({
          headline: `Latest closing balances add up to ${caMoney(total, currency)} across ${latest.size} account${latest.size === 1 ? "" : "s"}`,
          explanation: "Taken from the most recent validated-or-not statement per account; balances are printed figures, not computed ones.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["bank_name", "account_masked", "period_end", "closing_balance_minor", "validation_status"],
          rows: [...latest.values()],
          caveats: unvalidated > 0
            ? [`${unvalidated} of those statements have not passed balance validation, so treat their closing figure as provisional.`]
            : [],
        }));
      }

      case "coverage_gap": {
        const prepared: Prepared = {
          sql: `SELECT DISTINCT substr(t.posted_on, 1, 7) AS month, a.bank_name, a.account_masked, s.id AS statement_id,
                       s.validation_status
                  FROM transactions t
                  JOIN accounts a ON a.id = t.account_id
                  LEFT JOIN statements s ON s.id = t.statement_id
                 WHERE t.firm_id = @firmId AND t.posted_on BETWEEN @from AND @to${scopeSql(input.clientId)}
                 ORDER BY month`,
          params: base,
        };
        const rows = run(db, prepared);
        const gaps = rows.filter((row) => row.validation_status !== "passed");
        return persist(input, answer({
          headline: gaps.length === 0
            ? `Every month with activity in ${range.label} has a validated statement`
            : `${gaps.length} account-month${gaps.length === 1 ? "" : "s"} in ${range.label} are not on a validated statement`,
          explanation: "A month counts as covered only when the statement for it passed balance validation.",
          sql: prepared.sql,
          params: prepared.params,
          columns: ["month", "bank_name", "account_masked", "validation_status"],
          rows: gaps.length > 0 ? gaps : rows,
        }));
      }

      default: {
        return persist(input, answer({
          intent: "unsupported",
          status: "unsupported",
          headline: "I can only answer questions the ledger can prove",
          explanation:
            "Right now I can total income and expense, break spend down by category or merchant, list transfers, " +
            "find duplicates and gaps, and pull the latest balances. I will not estimate or forecast from these figures.",
          sql: "",
          suggestions: EXAMPLES,
        }));
      }
    }
  } catch (error) {
    return persist(input, answer({
      status: "error",
      headline: "That question could not be answered",
      explanation: error instanceof Error ? error.message : "The ledger query failed.",
    }));
  }
}

function findCategoryByName(db: Db, firmId: string, term: string) {
  const needle = term.trim().toLowerCase();
  if (needle.length < 2) return null;
  const categories = listCategories(firmId, db);
  const named = (row: (typeof categories)[number]) => row.name.toLowerCase();
  /*
   * A CA asks in terms of book heads, so a head beats a sub-category that merely contains
   * the word: "rent" means Rent & premises, not the locker rent line inside Banking & finance.
   */
  const heads = categories.filter((row) => !row.parent_id);
  const subs = categories.filter((row) => row.parent_id);
  return (
    heads.find((row) => named(row) === needle) ??
    subs.find((row) => named(row) === needle) ??
    heads.find((row) => named(row).includes(needle)) ??
    subs.find((row) => named(row).includes(needle)) ??
    heads.find((row) => needle.includes(named(row))) ??
    null
  );
}

/** Every question is logged with its SQL, which is what makes answers auditable later. */
function persist(input: AskInput, result: AgentResult): AgentResult {
  const db = input.db ?? getCaDb();
  const row: AgentQueryRow = insertAgentQuery(
    input.firmId,
    {
      client_id: input.clientId ?? null,
      actor_id: input.actorId ?? null,
      question: result.question,
      intent: result.intent,
      query_sql: result.sql || null,
      params_json: result.sql ? JSON.stringify(result.params) : null,
      summary: result.headline,
      row_count: result.rows.length,
      status: result.status,
      provider: "local-rule-engine",
      model: null,
    },
    db,
  );
  return { ...result, id: row.id };
}

export function recentQuestions(firmId: string, limit = 20, db: Db = getCaDb()): AgentQueryRow[] {
  return listAgentQueries(firmId, limit, db);
}

export const AGENT_EXAMPLES = EXAMPLES;
