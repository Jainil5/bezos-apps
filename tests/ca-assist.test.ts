import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCaTestDatabase, setCaTestDatabase, type Db } from "@/server/ca/connection";
import {
  ensureFirmForOrganization,
  seedChartOfAccounts,
  CA_CHART_OF_ACCOUNTS,
} from "@/server/ca/services/firm";
import {
  getFirmByOrganization,
  insertAccount,
  insertCategory,
  insertClient,
  insertRule,
  listCategories,
  listRules,
  listStatements,
  listTransactions,
  listAgentQueries,
  listClients,
  getTransaction,
  listReviewActions,
} from "@/server/ca/repositories/ledger";
import {
  parseBankAmountToMinor,
  normaliseStatementDate,
  parseStatementCsv,
  normaliseParsedStatement,
} from "@/server/ca/services/parser";
import { ingestStatement } from "@/server/ca/services/ingest";
import { readValidationReport, isStatementComplete } from "@/server/ca/services/validation";
import { applyCorrection, learnPattern } from "@/server/ca/services/categorize";
import { flowSummary, reviewStats, categoryBreakdown, statementCoverage, topMerchants } from "@/server/ca/services/analytics";
import { askAgent, classify, parseDateRange } from "@/server/ca/services/agent";
import { buildLedgerCsv, CA_EXPORT_HEADERS } from "@/server/ca/services/export";

let db: Db;
let firmId = "";
let clientId = "";
let savingsId = "";
let currentId = "";

beforeEach(() => {
  db = createCaTestDatabase();
  setCaTestDatabase(db);
  const firm = ensureFirmForOrganization({
    organizationId: "org_test",
    organizationName: "Mehta Associates",
    user: { id: "usr_1", email: "ca@example.com", displayName: "R. Mehta" },
  });
  firmId = firm.id;
  const client = insertClient(firmId, { name: "Blueground Cafes", entityType: "company" }, db);
  clientId = client.id;
  currentId = insertAccount(
    firmId,
    { clientId, bankName: "HDFC Bank", accountMasked: "4471", accountType: "current" },
    db,
  ).id;
  savingsId = insertAccount(
    firmId,
    { clientId, bankName: "ICICI Bank", accountMasked: "9932", accountType: "savings" },
    db,
  ).id;
});

afterEach(() => {
  setCaTestDatabase(null);
  db.close();
});

/** A closing balance that matches the lines, so the happy path validates. */
function statementPayload(overrides: Record<string, unknown> = {}) {
  const transactions: Record<string, unknown>[] = [
    { posted_on: "2026-04-03", narration: "UPI/SWIGGY LTD/PAYMENT DR", amount: "-1,450.00", balance: "9,88,550.00" },
    { posted_on: "2026-04-05", narration: "NEFT CR NORTHSIDE BAKERY GST INVOICE", amount: "2,40,000.00", balance: "12,28,550.00" },
    { posted_on: "2026-04-07", narration: "SALARY APRIL PAYROLL TRANSFER", amount: "-1,80,000.00", balance: "10,48,550.00" },
    { posted_on: "2026-04-10", narration: "SELF TRANSFER TO ICICI SAVINGS", amount: "-2,00,000.00", balance: "8,48,550.00" },
    { posted_on: "2026-04-12", narration: "CASH DEPOSIT BRANCH MAIN", amount: "25,000.00", balance: "8,73,550.00" },
  ];
  return {
    bank_name: "HDFC Bank",
    account_number: "50200044719931",
    currency: "INR",
    file_name: "hdfc-apr-2026.csv",
    period_start: "2026-04-01",
    period_end: "2026-04-30",
    opening_balance: "9,90,000.00",
    closing_balance: "8,73,550.00",
    transactions,
    ...overrides,
  };
}

describe("CA Assist firm provisioning", () => {
  it("reuses one firm per organization and seeds the chart of accounts", () => {
    const first = ensureFirmForOrganization({
      organizationId: "org_test",
      organizationName: "Mehta Associates",
      user: { id: "usr_1", email: "ca@example.com" },
    });
    const second = ensureFirmForOrganization({
      organizationId: "org_test",
      organizationName: "Mehta Associates",
      user: { id: "usr_2", email: "partner@example.com" },
    });
    expect(second.id).toBe(first.id);
    const categories = listCategories(first.id, db);
    expect(categories.length).toBeGreaterThan(40);
    expect(getFirmByOrganization("org_missing", db)).toBeUndefined();
  });

  it("seeding twice adds nothing and keeps parent/child structure", () => {
    const before = listCategories(firmId, db).length;
    expect(seedChartOfAccounts(firmId, db)).toBe(0);
    expect(listCategories(firmId, db).length).toBe(before);
    const parents = categoriesNamed("Rent & premises");
    expect(parents.parent.parent_id).toBeNull();
    expect(parents.children.length).toBeGreaterThan(0);
  });

  it("installs editable builtin rules instead of hidden logic", () => {
    const rules = listRules(firmId, db);
    expect(rules.length).toBeGreaterThan(20);
    expect(rules.every((rule) => rule.client_id === null)).toBe(true);
    expect(rules.find((rule) => rule.pattern === "SALARY")?.origin).toBe("builtin");
    expect(rules.find((rule) => rule.pattern === "SELF TRANSFER")?.mark_transfer).toBe(1);
  });
});

function categoriesNamed(name: string) {
  const all = listCategories(firmId, db);
  const parent = all.find((row) => row.name === name && row.parent_id === null);
  if (!parent) throw new Error(`missing category ${name}`);
  return { parent, children: all.filter((row) => row.parent_id === parent.id) };
}

describe("parser contract", () => {
  it("reads every amount convention banks print", () => {
    expect(parseBankAmountToMinor("1,234.56")).toEqual({ minor: 123456, sign: 1 });
    expect(parseBankAmountToMinor("-500")).toEqual({ minor: 50000, sign: -1 });
    expect(parseBankAmountToMinor("500 Dr")).toEqual({ minor: 50000, sign: -1 });
    expect(parseBankAmountToMinor("750 Cr")).toEqual({ minor: 75000, sign: 1 });
    expect(parseBankAmountToMinor("(250.00)")).toEqual({ minor: 25000, sign: -1 });
    expect(() => parseBankAmountToMinor("abc")).toThrow();
    expect(() => parseBankAmountToMinor("10.123")).toThrow();
  });

  it("reads the date formats seen across HDFC, ICICI and Axis exports", () => {
    expect(normaliseStatementDate("2026-04-05T00:00:00")).toBe("2026-04-05");
    expect(normaliseStatementDate("05/04/2026")).toBe("2026-04-05");
    expect(normaliseStatementDate("5-Apr-26")).toBe("2026-04-05");
    expect(normaliseStatementDate("Apr 5, 2026")).toBe("2026-04-05");
    expect(() => normaliseStatementDate("soon")).toThrow();
  });

  it("turns a bank CSV export into the same contract the parser backend will post", () => {
    const csv = [
      "Posted Date,Narration,Chq No/Ref No,Withdrawal Amt,Deposit Amt,Closing Balance",
      "01/04/2026,UPI/AMAZON PAY/RENT PAYMENT,4821,25000,,9,65,000",
      "03/04/2026,NEFT CR CLIENT INVOICE 44,NEFT91,  ,40000.50,10,05,000.50",
    ].join("\n");
    const parsed = parseStatementCsv(csv, { bankName: "HDFC Bank", accountNumber: "5020004471" });
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.period_start).toBe("2026-04-01");
    expect(parsed.period_end).toBe("2026-04-03");
    expect(parsed.closing_balance).toBe("1005000.50");
    expect(parsed.bank_name).toBe("HDFC Bank");
    expect(() => parseStatementCsv("a,b\n1,2")).toThrow();
  });

  it("rejects a malformed payload with a readable message", () => {
    expect(() => normaliseParsedStatement({ bank_name: "X" })).toThrow();
    expect(() =>
      normaliseParsedStatement({ ...statementPayload(), transactions: [{ posted_on: "2026-04-02" }] }),
    ).toThrow(/amount/);
  });
});

describe("statement ingest and validation", () => {
  it("writes the ledger and passes when the printed closing balance agrees", () => {
    const result = ingestStatement({
      firmId,
      clientId,
      accountId: currentId,
      payload: statementPayload(),
      source: "parser",
      db,
    });
    expect(result.inserted).toBe(5);
    expect(result.validation.status).toBe("passed");
    expect(result.validation.driftMinor).toBe(0);
    expect(result.validation.balanceLineCount).toBe(5);
    expect(isStatementComplete(statementRow(result.statementId))).toBe(true);
  });

  it("fails validation when a line is missing, and reports the drift", () => {
    const payload = statementPayload();
    payload.transactions = payload.transactions.slice(0, 4);
    const result = ingestStatement({ firmId, clientId, accountId: currentId, payload, db });
    expect(result.validation.status).toBe("failed");
    expect(result.validation.driftMinor).toBe(-2500000);
    const codes = result.validation.issues.map((issue) => issue.code);
    expect(codes).toContain("closing_balance");
    const stored = listTransactions(firmId, {}, db);
    expect(stored).toHaveLength(4);
    expect(readValidationReport(statementRow(result.statementId))?.status).toBe("failed");
  });

  it("catches a broken running balance mid-statement", () => {
    const payload = statementPayload();
    payload.transactions = [
      { posted_on: "2026-04-03", narration: "UPI PAYMENT DR", amount: "-1,000.00", balance: "9,89,000.00" },
      { posted_on: "2026-04-04", narration: "UPI PAYMENT DR", amount: "-1,000.00", balance: "9,86,000.00" },
      { posted_on: "2026-04-05", narration: "NEFT CR", amount: "2,000.00", balance: "9,88,000.00" },
      { posted_on: "2026-04-06", narration: "BANK CHARGES", amount: "-15,000.00", balance: "9,73,000.00" },
      { posted_on: "2026-04-07", narration: "REFUND", amount: "-40,000.00", balance: "9,33,000.00" },
      { posted_on: "2026-04-08", narration: "INTEREST CREDIT", amount: "-100,000.00", balance: "8,33,000.00" },
    ];
    const result = ingestStatement({ firmId, clientId, accountId: savingsId, payload, db });
    const chain = result.validation.issues.filter((issue) => issue.code === "running_balance_chain");
    expect(chain.length).toBeGreaterThan(0);
    expect(chain[0].sourceLine).toBe(2);
  });

  it("flags a transaction dated outside the statement period", () => {
    const payload = statementPayload();
    payload.period_start = "2026-04-05";
    payload.period_end = "2026-04-30";
    const result = ingestStatement({ firmId, clientId, accountId: currentId, payload, db });
    expect(result.validation.issues.some((issue) => issue.code === "period_coverage")).toBe(true);
  });

  it("treats a second upload of the same file as a no-op", () => {
    const first = ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const second = ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    expect(second.duplicateOf).toBe(first.statementId);
    expect(second.inserted).toBe(0);
    expect(listStatements(firmId, {}, db)).toHaveLength(1);
    expect(listTransactions(firmId, {}, db)).toHaveLength(5);
  });

  it("refuses to attach a statement to another firm's account", () => {
    expect(() =>
      ingestStatement({
        firmId,
        clientId,
        accountId: "acc_does_not_exist",
        payload: statementPayload(),
        db,
      }),
    ).toThrow(/Account/);
  });
});

function statementRow(id: string) {
  const row = listStatements(firmId, {}, db).find((statement) => statement.id === id);
  if (!row) throw new Error("statement missing");
  return row;
}

describe("categorisation", () => {
  it("applies builtin rules and keeps transfers out of income and expense", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const rows = listTransactions(firmId, {}, db);
    const byNarration = new Map(rows.map((row) => [row.narration, row]));

    const salary = byNarration.get("SALARY APRIL PAYROLL TRANSFER");
    expect(salary?.category_id).toBe(categoriesNamed("Salaries & staff").parent.id);
    expect(salary?.review_status).toBe("auto");
    expect(salary?.categorised_by).toBe("firm_rule");

    const transfer = byNarration.get("SELF TRANSFER TO ICICI SAVINGS");
    expect(transfer?.is_transfer).toBe(1);
    expect(transfer?.direction).toBe("self_transfer");
    expect(transfer?.category_id).toBe(categoriesNamed("Inter-account transfer").parent.id);

    const summary = flowSummary(firmId, {}, db);
    // income = 2,40,000 + 25,000 · expense = 1,450 + 1,80,000 · transfer excluded
    expect(summary.incomeMinor).toBe(2_65_00_000);
    expect(summary.expenseMinor).toBe(1_81_45_000);
    expect(summary.transferOutMinor).toBe(2_00_00_000);
  });

  it("sends below-threshold and suspicious lines to the review queue", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const rows = listTransactions(firmId, {}, db);
    // CASH DEPOSIT is a 65% rule against an 80% threshold.
    const cash = rows.find((row) => row.narration.startsWith("CASH DEPOSIT"));
    expect(cash?.review_status).toBe("pending");
    // ₹2.4L round-figure credit stays automatic, the food-order one does not.
    const swiggy = rows.find((row) => row.narration.startsWith("UPI/SWIGGY"));
    expect(swiggy?.review_status).toBe("pending");
    const stats = reviewStats(firmId, {}, db);
    expect(stats.pending).toBeGreaterThan(0);
  });

  it("prefers a client rule over the firm rule", () => {
    const income = categoriesNamed("Business income");
    insertRule(
      firmId,
      {
        clientId,
        pattern: "NEFT CR NORTHSIDE",
        categoryId: income.parent.id,
        subCategoryId: income.children[0].id,
        origin: "manual",
      },
      db,
    );
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const row = listTransactions(firmId, { search: "NORTHSIDE" }, db)[0];
    expect(row.categorised_by).toBe("client_rule");
    expect(row.category_id).toBe(income.parent.id);
    expect(row.sub_category_id).toBe(income.children[0].id);
  });

  it("records an audit trail and can learn a rule from a correction", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const target = listTransactions(firmId, { search: "SWIGGY" }, db)[0];
    const expense = categoriesNamed("Suppliers & inventory");
    const outcome = applyCorrection(
      firmId,
      {
        transactionId: target.id,
        actorId: "fhu_test",
        categoryId: expense.parent.id,
        subCategoryId: expense.children[0].id,
        learnRule: true,
        note: "Bulk order for the cafe",
      },
      db,
    );
    expect(outcome.changed.join(" ")).toMatch(/learned rule/);
    const after = getTransaction(firmId, target.id, db);
    expect(after?.review_status).toBe("reviewed");
    expect(after?.categorised_by).toBe("manual");
    expect(after?.confidence_bps).toBe(10_000);
    const trail = listReviewActions(firmId, target.id, db);
    expect(trail).toHaveLength(1);
    expect(JSON.parse(trail[0].old_json ?? "{}").review_status).toBe("pending");
    const learned = listRules(firmId, db).find((rule) => rule.origin === "learned");
    expect(learned?.pattern).toBe(learnPattern(target));
    expect(learned?.client_id).toBe(clientId);
  });

  it("does not invent a category that is not in the chart", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const unsorted = listTransactions(firmId, {}, db)[0];
    expect(() =>
      applyCorrection(firmId, { transactionId: unsorted.id, categoryId: "cat_fake" }, db),
    ).toThrow(/chart of accounts/);
  });

  it("uses a parser suggestion only when it names a real head, and still asks a human", () => {
    const payload = statementPayload({
      closing_balance: "9,86,800.00",
      transactions: [
        {
          posted_on: "2026-04-06",
          narration: "POS 8821 STORE PURCHASE",
          amount: "-2,300.00",
          balance: "9,87,700.00",
          category_hint: "Utilities & telecom",
          confidence: 0.72,
        },
        {
          posted_on: "2026-04-09",
          narration: "MT RANDOM PAYEE",
          amount: "-900.00",
          balance: "9,86,800.00",
          category_hint: "Crypto purchases",
        },
      ],
    });
    ingestStatement({ firmId, clientId, accountId: currentId, payload, db });

    const rows = listTransactions(firmId, {}, db);
    const hinted = rows.find((row) => row.narration.startsWith("POS 8821"));
    const unknown = rows.find((row) => row.narration.startsWith("MT RANDOM"));
    expect(hinted?.categorised_by).toBe("parser");
    expect(hinted?.category_id).toBe(categoriesNamed("Utilities & telecom").parent.id);
    // 72% against an 80% threshold: the hint fills the cell but does not close the line.
    expect(hinted?.review_status).toBe("pending");
    expect(unknown?.category_id).toBeNull();
    expect(unknown?.categorised_by).toBe("unset");
  });

  it("matches a rule on the whole phrase, not on letters inside another word", () => {
    /** "CURRENT" contains RENT and "BOTTOM" contains ATM — neither should fire. */
    ingestStatement({
      firmId,
      clientId,
      accountId: currentId,
      payload: statementPayload({
        closing_balance: "12,88,800.00",
        transactions: [
          {
            posted_on: "2026-04-06",
            narration: "NEFT DR FROM OWN ACCOUNT HDFC CURRENT A/C 4771",
            amount: "3,00,000.00",
            balance: "12,90,000.00",
          },
          {
            posted_on: "2026-04-09",
            narration: "POS BOTTOM LOT RESTAURANT SUPPLY",
            amount: "-1,200.00",
            balance: "12,88,800.00",
          },
        ],
      }),
      db,
    });
    const rows = listTransactions(firmId, {}, db);
    const mirror = rows.find((row) => row.narration.includes("CURRENT A/C"));
    expect(mirror?.is_transfer).toBe(1);
    expect(mirror?.category_id).toBe(categoriesNamed("Inter-account transfer").parent.id);
    const bottom = rows.find((row) => row.narration.startsWith("POS BOTTOM"));
    expect(bottom?.is_transfer).toBe(0);
    expect(bottom?.category_id).toBeNull();
  });
});

describe("analytics", () => {
  it("groups spend by category with sub-category detail", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const rows = categoryBreakdown(firmId, "expense", {}, 10, db);
    expect(rows[0].name).toBe("Salaries & staff");
    expect(rows[0].amountMinor).toBe(1_80_00_000);
    expect(rows[0].shareBps).toBeGreaterThan(9000);
    expect(rows[0].children.map((child) => child.name)).toContain("Salary");
  });

  it("lists merchants by money out and excludes transfers", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const merchants = topMerchants(firmId, {}, 10, db);
    expect(merchants.map((row) => row.name)).toContain("SWIGGY");
    expect(merchants.some((row) => row.name.includes("ICICI"))).toBe(false);
  });

  it("shows which months are missing a validated statement", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const coverage = statementCoverage(firmId, clientId, db);
    expect(coverage).toHaveLength(1);
    expect(coverage[0].month).toBe("2026-04");
    expect(coverage[0].validatedCount).toBe(1);
    expect(coverage[0].missing).toBe(false);
  });
});

describe("ask ai", () => {
  beforeEach(() => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
  });

  it("answers from a ledger query rather than an estimate", () => {
    const answer = askAgent({ firmId, question: "Total expenses this month", today: "2026-04-30", db });
    expect(answer.status).toBe("answered");
    expect(answer.intent).toBe("expense_total");
    expect(answer.sql).toMatch(/SUM\(t.debit_minor\)/);
    expect(answer.sql).toMatch(/is_transfer = 0/);
    expect(answer.params).toMatchObject({ firmId });
    expect(answer.headline).toContain("1,81,450.00");
  });

  it("logs every question with the statement that produced the answer", () => {
    askAgent({ firmId, question: "What still needs review?", db });
    const logged = listAgentQueries(firmId, 5, db);
    expect(logged).toHaveLength(1);
    expect(logged[0].provider).toBe("local-rule-engine");
    expect(logged[0].intent).toBe("review_queue");
    expect(logged[0].query_sql).toContain("firm_id");
    expect(JSON.parse(logged[0].params_json ?? "{}").firmId).toBe(firmId);
  });

  it("says it does not know instead of guessing", () => {
    const answer = askAgent({ firmId, question: "What will my tax be next year?", db });
    expect(answer.status).toBe("unsupported");
    expect(answer.suggestions.length).toBeGreaterThan(0);
    expect(answer.sql).toBe("");
    expect(classify("predict my revenue")).toEqual({ intent: "unsupported" });
  });

  it("scopes an answer to one client and cannot cross firms", () => {
    const other = ensureFirmForOrganization({
      organizationId: "org_other",
      organizationName: "Other Practice",
      user: { id: "usr_9", email: "other@example.com" },
    });
    expect(other.id).not.toBe(firmId);
    expect(listClients(other.id, {}, db)).toHaveLength(0);
    const answer = askAgent({ firmId: other.id, question: "Total expenses this month", db });
    expect(answer.rows[0]?.expense_minor ?? 0).toBe(0);
  });

  it("reads a period out of the question", () => {
    const range = parseDateRange("How much rent in March 2026?", "2026-05-12");
    expect(range).toMatchObject({ from: "2026-03-01", to: "2026-03-31" });
    const fy = parseDateRange("total income FY 2025", "2026-05-12");
    expect(fy.from).toBe("2025-04-01");
    expect(fy.to).toBe("2026-03-31");
    const lastMonth = parseDateRange("expenses last month", "2026-01-15");
    expect(lastMonth.from).toBe("2025-12-01");
    expect(lastMonth.to).toBe("2025-12-31");
  });

  it("names a merchant question as merchant spend", () => {
    expect(classify("how much did I pay swiggy?").intent).toBe("merchant_total");
    const answer = askAgent({ firmId, question: "How much did I pay swiggy?", today: "2026-04-30", db });
    expect(answer.rows.length).toBeGreaterThan(0);
    expect(answer.headline).toContain("1,450.00");
  });
});

describe("ledger export", () => {
  it("exports the filtered ledger with its source references", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const { csv, rowCount } = buildLedgerCsv(firmId, { clientId }, 5000, db);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(CA_EXPORT_HEADERS.join(","));
    expect(rowCount).toBe(5);
    expect(lines.length).toBe(6);
    expect(csv).toContain("SELF TRANSFER TO ICICI SAVINGS");
    expect(csv).toContain("HDFC Bank");
  });
});

describe("tenancy isolation", () => {
  it("keeps every read scoped to the requesting firm", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const other = ensureFirmForOrganization({
      organizationId: "org_other",
      organizationName: "Other Practice",
      user: { id: "usr_9", email: "other@example.com" },
    });
    const otherClient = insertClient(other.id, { name: "Other Client" }, db);
    expect(getTransaction(other.id, listTransactions(firmId, {}, db)[0].id, db)).toBeUndefined();
    expect(listTransactions(other.id, {}, db)).toHaveLength(0);
    expect(listClients(other.id, {}, db).map((row) => row.id)).toEqual([otherClient.id]);
    expect(flowSummary(other.id, {}, db).incomeMinor).toBe(0);
  });

  it("stores account numbers masked", () => {
    ingestStatement({ firmId, clientId, accountId: currentId, payload: statementPayload(), db });
    const accounts = listAccountsForTest();
    expect(accounts.map((row) => row.account_masked)).toContain("4471");
    expect(accounts.some((row) => (row.account_masked ?? "").length > 4)).toBe(false);
  });
});

function listAccountsForTest() {
  return db.prepare("SELECT * FROM accounts WHERE firm_id = ?").all(firmId) as {
    account_masked: string | null;
  }[];
}

/** The chart is the product's guardrail: every name must exist as a book head. */
describe("chart of accounts", () => {
  it("covers the heads a practice needs and every group in the schema", () => {
    const groups = new Set(CA_CHART_OF_ACCOUNTS.map((group) => group.grp));
    expect([...groups].sort()).toEqual(["asset", "expense", "income", "liability", "transfer"]);
    const names = new Set(listCategories(firmId, db).map((row) => row.name));
    for (const required of ["Business income", "Salaries & staff", "Inter-account transfer", "Tax paid", "Personal / non-business"]) {
      expect(names.has(required)).toBe(true);
    }
    // a category inserted by hand still needs a group
    expect(insertCategory(firmId, { name: "Custom head", grp: "expense" }, db).parent_id).toBeNull();
  });
});
