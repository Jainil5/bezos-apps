import { getDb, resolveDbPath } from "../src/server/db/connection";
import { minorToMajorString } from "../src/lib/money";
import { closeCaDatabase, getCaDb, resolveCaDbPath } from "../src/server/ca/connection";
import { getFirmByOrganization, listCategories, type TransactionRow } from "../src/server/ca/repositories/ledger";
import { ensureFirmForOrganization } from "../src/server/ca/services/firm";
import { saveClient, setClientStatus } from "../src/server/ca/services/clients";
import { ingestStatement } from "../src/server/ca/services/ingest";
import { sampleStatementSource } from "../src/server/ca/services/parser";
import { applyCorrection, reapplyRules } from "../src/server/ca/services/categorize";
import { askAgent } from "../src/server/ca/services/agent";

/**
 * Loads a demo ledger into the CA Assist database so the product can be walked through
 * on screen: clients, bank accounts, thirty-odd statements, a few hundred classified
 * transactions, an open review queue, a failed balance check, and Ask AI history.
 *
 * Nothing here writes rows by hand. Every statement goes through ingestStatement() — the
 * exact parser contract /api/ca/statements accepts — and every review decision goes
 * through applyCorrection(). If the seeder produces something, the real pipeline produces
 * the same thing. The narrations are synthetic, and every statement is labelled with the
 * fixture parser so demo rows can never be mistaken for parsed uploads.
 *
 * Usage: npm run seed:ca        (run npm run seed:demo first for the suite sign-in)
 *        npm run db:reset:ca -- --yes   to start the ledger over
 */

/* ------------------------------ generators ------------------------------ */

type Month = string;

interface Line {
  day: number;
  /** Real bank narration: UPI/NEFT/CHQ prefixes, branch names, invoice numbers. */
  narration: string;
  /** Signed rupees. Negative is money out of the account. */
  rupees: number;
  /** ± rupees of deterministic month-to-month variation. */
  wobble?: number;
  /** Appear in every n-th statement instead of every month (1 or undefined = monthly). */
  every?: number;
  /** What the statement parser claims the line is, matched against the chart of accounts. */
  hint?: string;
  /** Parser confidence in the contract's 0..1 form. Below the firm threshold means review. */
  confidence?: number;
}

interface AccountSpec {
  bank: string;
  accountNumber: string;
  accountType: "current" | "savings";
  ifsc: string;
  openingRupees: number;
  months: Month[];
  lines: Line[];
  /**
   * A month whose printed closing balance disagrees with its own lines — the shape of a
   * real parser failure, where one line never made it out of the PDF. It stays in the
   * ledger and blocks that statement from being called complete.
   */
  missingFrom?: Month;
  missingRupees?: number;
}

interface ClientSpec {
  key: string;
  name: string;
  entityType: string;
  gstin: string | null;
  pan: string | null;
  description: string;
  notes: string;
  status?: string;
  accounts: AccountSpec[];
}

function monthRange(start: Month, count: number): Month[] {
  const [year, month] = start.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const zeroBased = year * 12 + (month - 1) + index;
    return `${Math.floor(zeroBased / 12)}-${String((zeroBased % 12) + 1).padStart(2, "0")}`;
  });
}

function lastDayOf(month: Month): string {
  const [year, index] = month.split("-").map(Number);
  return String(new Date(Date.UTC(year, index, 0)).getUTCDate()).padStart(2, "0");
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic variation, so two runs produce the same ledger and no Math.random is involved. */
function wobble(key: string, rupees: number): number {
  const steps = Math.max(1, Math.round(rupees / 10));
  return ((stableHash(key) % (steps * 2 + 1)) - steps) * 10;
}

/* -------------------------------- dataset -------------------------------- */

/**
 * Four clients, three with statements. FY 2025-26 through FY 2026-27 so both a closed
 * year and the year to date are on screen, and "last month" still has data.
 */
const CLIENTS: ClientSpec[] = [
  {
    key: "sunrise",
    name: "Sunrise Interiors LLP",
    entityType: "llp",
    gstin: "27AAFLS1234R1ZQ",
    pan: "AAFLS1234R",
    description: "Commercial interior fit-outs, Mumbai and Pune. GST-registered, monthly filing.",
    notes: "Audited under the Companies Act. Rent is the biggest fixed cost; site payments vary.",
    accounts: [
      {
        bank: "HDFC Bank",
        accountNumber: "50200044771",
        accountType: "current",
        ifsc: "HDFC0000078",
        openingRupees: 1840000,
        months: monthRange("2025-08", 16),
        lines: [
          { day: 2, narration: "NEFT CR ACME CORPORATE SERVICES INTERIOR WORKS INV", rupees: 585000, wobble: 40000, hint: "Business income", confidence: 0.86 },
          { day: 9, narration: "UPI CR DESIGN HABITATE LLP PROJECT ADVANCE", rupees: 125000, wobble: 20000, every: 2, hint: "Business income", confidence: 0.74 },
          { day: 16, narration: "NEFT CR VERVE HOMES PVT LTD BILL OF QUANTITY 12", rupees: 240000, wobble: 30000, hint: "Business income", confidence: 0.88 },
          { day: 24, narration: "CHQ CR GOLDEN TREE INFRASTRUCTURE RETAINER", rupees: 95000, wobble: 8000, every: 3 },
          { day: 27, narration: "CASH DEPOSIT BRANCH MALAD WEST COUNTER SALES", rupees: 68000, wobble: 6000 },
          { day: 5, narration: "OFFICE RENT AUTO DEBIT POWAI MUMBAI", rupees: -185000 },
          { day: 5, narration: "RENT WAREHOUSE ANDHERI EAST QUARTERLY", rupees: -250000, every: 3 },
          { day: 7, narration: "SALARY PAYROLL NEFT STAFF MONTHLY", rupees: -420000, wobble: 15000 },
          { day: 8, narration: "UPI/GLOWWORKS SITE CONTRACTOR FITOUT", rupees: -96000, wobble: 12000, every: 2, hint: "Suppliers & inventory", confidence: 0.68 },
          { day: 10, narration: "ADPOW BSES RAJASTHAN POWER LIMITED", rupees: -38500, wobble: 4000 },
          { day: 11, narration: "AUTOPAY JIO POSTPAID BROADBAND OFFICE", rupees: -4850 },
          { day: 12, narration: "AWS CLOUD PAYMENTS PTE LTD", rupees: -26400, wobble: 3000 },
          { day: 15, narration: "CHEQUE ADVOCATE RAKESH SHARMA LEGAL FEE", rupees: -55000, every: 4 },
          { day: 17, narration: "UPI/IRCTC TRAIN TICKETS SITE VISIT", rupees: -18650, wobble: 2500 },
          { day: 18, narration: "BIGBAKET ORDER STAFF PANTRY", rupees: -3240, wobble: 700 },
          { day: 19, narration: "RAZORPAY PAYMENT GATEWAY MDR", rupees: -12760, wobble: 1500 },
          { day: 20, narration: "SABLE FABRICS PVT LTD YARN INV", rupees: -148000, wobble: 9000, every: 2 },
          { day: 21, narration: "NEFT TO OWN ICICI SAVINGS A/C 4522", rupees: -300000, every: 2 },
          { day: 22, narration: "ATM CASH WITHDRAWAL LIMIT", rupees: -40000 },
          { day: 23, narration: "BANK CHARGES NEFT SERVICE TAX", rupees: -1180 },
          { day: 26, narration: "CGST 2245 PAYMENT GSTR 3B", rupees: -96000, wobble: 8000, every: 3 },
          { day: 26, narration: "CHALLAN 280 INCOME TAX ADVANCE QUARTER", rupees: -150000, every: 3 },
          { day: 28, narration: "CHQ NO 447121 DRAWN PAID AT BRANCH", rupees: -25000, every: 5 },
        ],
      },
      {
        bank: "ICICI Bank",
        accountNumber: "000109384522",
        accountType: "savings",
        ifsc: "ICIC0001234",
        openingRupees: 740000,
        months: monthRange("2026-06", 6),
        lines: [
          { day: 3, narration: "NEFT DR FROM OWN ACCOUNT HDFC CURRENT A/C 4771", rupees: 300000, every: 2 },
          { day: 6, narration: "FD INTEREST CREDIT QUARTERLY SAVINGS", rupees: 11250, every: 2 },
          { day: 12, narration: "SYSTEMATIC INVESTMENT PLAN HDFC AMC MUTUAL FUND", rupees: -60000, hint: "Investment", confidence: 0.78 },
          { day: 18, narration: "ICICI BANK CREDIT CARD BILL PAYMENT", rupees: -42350, wobble: 6000, hint: "Credit card bill", confidence: 0.82 },
          { day: 22, narration: "UPI/CROMPTON SERVICE CENTRE AC SERVICE", rupees: -8400, wobble: 900 },
        ],
      },
    ],
  },
  {
    key: "blueground",
    name: "Blueground Cafe Pvt Ltd",
    entityType: "company",
    gstin: "06AAECB4455P1Z8",
    pan: "AAECB4455P",
    description: "Two-outlet cafe, Mumbai. Card settlements daily, cash heavy at the counter.",
    notes: "Owner wants month-by-month food cost against covers, so line-level detail matters.",
    accounts: [
      {
        bank: "HDFC Bank",
        accountNumber: "5010004456",
        accountType: "current",
        ifsc: "HDFC0000123",
        openingRupees: 620000,
        months: monthRange("2026-04", 8),
        lines: [
          { day: 1, narration: "POS BATCH SETTLEMENT RAZORPAY CARD SALES", rupees: 268000, wobble: 25000, hint: "Business income", confidence: 0.9 },
          { day: 2, narration: "UPI CR BLUEGROUND CAFE COUNTER COLLECTION", rupees: 96000, wobble: 15000, hint: "Business income", confidence: 0.66 },
          { day: 4, narration: "NEFT CR NORTHSIDE BAKERY WHOLESALE INVOICE", rupees: 120000, wobble: 12000, hint: "Business income", confidence: 0.84 },
          { day: 6, narration: "RENT RESTAURANT PREMISES BANDELINKH MUMBAI", rupees: -140000 },
          { day: 8, narration: "SALARY STAFF PAYROLL WAITER KITCHEN", rupees: -185000, wobble: 9000 },
          { day: 9, narration: "CASH PURCHASE FRESH VEGETABLES MANDAI", rupees: -46000, wobble: 5000, hint: "Suppliers & inventory", confidence: 0.6 },
          { day: 11, narration: "ADPOW MCD ELECTRICITY BILL RESTAURANT", rupees: -27500, wobble: 2500 },
          { day: 14, narration: "POCKET FS PAYOUT AGGREGATOR SALES", rupees: 84000, wobble: 9000, hint: "Business income", confidence: 0.8 },
          { day: 17, narration: "CUPS LIDS PACKAGING MATERIAL ORDER", rupees: -38000, wobble: 4000, hint: "Suppliers & inventory", confidence: 0.7 },
          { day: 18, narration: "SWIGGY ORDER TEAM DINNER OFFICE", rupees: -2400, wobble: 600 },
          { day: 19, narration: "SMB OVERLIMIT CASH CHARGES", rupees: -1250 },
          { day: 20, narration: "META ADS BLUEGROUND CAFE CAMPAIGN", rupees: -32000, wobble: 5000 },
          { day: 22, narration: "CASH DEPOSIT BRANCH COUNTER WEEKLY", rupees: 125000, wobble: 10000 },
          { day: 24, narration: "GST PAYMENT CGST SGST RETURN", rupees: -64000, wobble: 5000, every: 2 },
          { day: 26, narration: "NEFT TO OWN AXIS SAVINGS A/C 1456", rupees: -80000, every: 2 },
        ],
      },
      {
        bank: "Axis Bank",
        accountNumber: "918020001456",
        accountType: "savings",
        ifsc: "AXIS0000123",
        openingRupees: 310000,
        months: monthRange("2026-08", 4),
        lines: [
          { day: 3, narration: "NEFT DR FROM OWN ACCOUNT HDFC CURRENT A/C 4456", rupees: 80000 },
          { day: 10, narration: "BANK INTEREST CREDIT SAVINGS ACCOUNT", rupees: 3200, wobble: 300 },
          { day: 15, narration: "GOLD COIN PURCHASE SHREE JEWELLERS SURAT", rupees: -55000, every: 2, hint: "Investment", confidence: 0.7 },
          { day: 21, narration: "ZOOM SUBSCRIPTION ANNUAL RENEWAL", rupees: -15000, every: 4 },
        ],
      },
    ],
  },
  {
    key: "kavya",
    name: "Kavya Textiles",
    entityType: "proprietorship",
    gstin: "33AKTPK7890L1ZV",
    pan: "AKTPK7890L",
    description: "Fabric wholesale, Surat. Statement PDFs are the messiest of the lot.",
    notes: "One February statement is short a line — kept on purpose so the balance gate is visible.",
    accounts: [
      {
        bank: "Kotak Mahindra Bank",
        accountNumber: "6111012345678",
        accountType: "current",
        ifsc: "KKBK0061110",
        openingRupees: 480000,
        months: ["2026-02", "2026-04", "2026-06", "2026-08", "2026-10"],
        missingFrom: "2026-02",
        missingRupees: 18500,
        lines: [
          { day: 3, narration: "UPI CR WHOLESALE FABRIC BUYER RAJASTHAN", rupees: 165000, wobble: 20000, hint: "Business income", confidence: 0.8 },
          { day: 7, narration: "NEFT CR SURYA TRADING COMPANY OUTSTANDING", rupees: 210000, wobble: 15000, hint: "Business income", confidence: 0.72 },
          { day: 9, narration: "SABLE FABRICS PVT LTD YARN INV", rupees: -148000, wobble: 12000 },
          { day: 12, narration: "DTDC COURIER CHARGES DISPATCH", rupees: -6400, wobble: 500 },
          { day: 14, narration: "RENT SHOWROOM SURAT MAIN ROAD", rupees: -52000 },
          { day: 18, narration: "AUDIT FEE M/s DESHPANDE AND ASSOCIATES", rupees: -540000, every: 4 },
          { day: 20, narration: "TDS 194C DEPOSIT PROPRIETOR NAME", rupees: -22000, every: 2 },
          { day: 22, narration: "PETROL HINDUSTAN PETROL PUMP DABHEL", rupees: -6800, wobble: 800 },
          { day: 24, narration: "CHQ NO 558210 DRAWN PAID AT BRANCH", rupees: -30000, every: 2 },
          { day: 26, narration: "ELECTRICITY BILL ADPOW GUJARAT UJVNL", rupees: -18400, wobble: 1500 },
          { day: 27, narration: "IMPS TO OWN SBI SAVINGS A/C 9010", rupees: -75000, every: 2 },
          { day: 28, narration: "UPI/ZARA STORE FAMILY CLOTHES", rupees: -11500, every: 3, hint: "Personal / non-business", confidence: 0.64 },
        ],
      },
    ],
  },
  {
    key: "meera",
    name: "Meera Wellness Studio",
    entityType: "individual",
    gstin: null,
    pan: "AAAPM1234L",
    description: "Yoga studio, unregistered for GST. Onboarding pack received, statements not sent yet.",
    notes: "Deliberately has no ledger so the empty client view is part of the demo.",
    status: "inactive",
    accounts: [],
  },
];

/* ------------------------------- suite sign-in ------------------------------ */

const suite = getDb();
const organization = suite
  .prepare("SELECT id, name, currency, timezone FROM organizations ORDER BY created_at LIMIT 1")
  .get() as { id: string; name: string; currency: string; timezone: string } | undefined;
if (!organization) {
  console.error("No suite workspace found. Load the shared demo first: npm run seed:demo");
  process.exit(1);
}
const owner = suite
  .prepare(
    `SELECT u.id, u.email, u.display_name FROM users u
     JOIN organization_members m ON m.user_id = u.id
     WHERE m.organization_id = @id ORDER BY m.created_at LIMIT 1`,
  )
  .get({ id: organization.id }) as { id: string; email: string; display_name: string } | undefined;
if (!owner) {
  console.error("That workspace has no member to attribute the ledger to. Run npm run seed:demo.");
  process.exit(1);
}

const db = getCaDb();
const existing = getFirmByOrganization(organization.id, db);
if (existing && (db.prepare("SELECT COUNT(*) AS c FROM clients WHERE firm_id = ?").get(existing.id) as { c: number }).c > 0) {
  console.log(`CA Assist already has a ledger for "${organization.name}".`);
  console.log("Start over with: npm run db:reset:ca -- --yes && npm run seed:ca");
  process.exit(0);
}

/**
 * The firm is created through the same service a signed-in request uses. Currency is
 * forced to INR because the demo narrations, GST heads and the ₹ on screen assume it —
 * the suite workspace itself is a USD cafe.
 */
const firm = ensureFirmForOrganization({
  organizationId: organization.id,
  organizationName: organization.name,
  currency: "INR",
  user: { id: owner.id, email: owner.email, displayName: owner.display_name },
});
const currency = "INR";
if (firm.currency !== currency) {
  db.prepare("UPDATE firms SET currency = ? WHERE id = ?").run(currency, firm.id);
  console.log(`Set the firm currency from ${firm.currency} to ${currency} for the rupee demo ledger.`);
}

/* --------------------------------- clients --------------------------------- */

const clientIds = new Map<string, string>();
for (const spec of CLIENTS) {
  const client = saveClient(
    firm.id,
    {
      name: spec.name,
      entityType: spec.entityType,
      gstin: spec.gstin,
      pan: spec.pan,
      businessDescription: spec.description,
      notes: spec.notes,
    },
    owner.id,
    db,
  );
  if (spec.status) setClientStatus(firm.id, client.id, spec.status, owner.id, db);
  clientIds.set(spec.key, client.id);
}

/* -------------------------------- statements -------------------------------- */

const source = sampleStatementSource();
let insertedLines = 0;
let skippedLines = 0;
let passedStatements = 0;
let failedStatements = 0;

for (const spec of CLIENTS) {
  const clientId = clientIds.get(spec.key);
  if (!clientId) continue;
  for (const account of spec.accounts) {
    /** Opening balance threads from the previous statement's *printed* closing balance. */
    let openingMinor = account.openingRupees * 100;
    account.months.forEach((month, index) => {
      /** Sorted by day, because the validator follows the printed running balance in date order. */
      const lines = account.lines
        .filter((line) => !line.every || index % line.every === 0)
        .sort((a, b) => a.day - b.day);
      if (lines.length === 0) return;

      const transactions: Record<string, unknown>[] = [];
      let runningMinor = openingMinor;
      let page = 1;
      lines.forEach((line, position) => {
        const key = `${spec.key}|${account.bank}|${month}|${line.narration}`;
        const rupees = line.rupees + (line.wobble ? wobble(key, line.wobble) : 0);
        const deltaMinor = rupees * 100;
        runningMinor += deltaMinor;
        if (position > 0 && position % 22 === 0) page += 1;
        const amount = minorToMajorString(deltaMinor, currency);
        const balance = minorToMajorString(runningMinor, currency);
        transactions.push({
          posted_on: `${month}-${String(line.day).padStart(2, "0")}`,
          narration: line.narration,
          reference: `${account.bank.slice(0, 4).toUpperCase()}${month.replace("-", "")}${String(position + 1).padStart(4, "0")}`,
          amount,
          balance,
          ...(line.hint ? { category_hint: line.hint } : {}),
          ...(line.confidence === undefined ? {} : { confidence: line.confidence }),
          source_page: page,
          source_line: position + 1,
          raw_text: `${month}-${String(line.day).padStart(2, "0")},${line.narration},${amount},${balance}`,
        });
      });

      /** One statement is printed short of its own lines, exactly as a dropped PDF row looks. */
      const missingMinor = account.missingFrom === month ? (account.missingRupees ?? 0) * 100 : 0;
      const printedClosingMinor = runningMinor - missingMinor;

      const result = ingestStatement({
        firmId: firm.id,
        clientId,
        payload: {
          bank_name: account.bank,
          account_number: account.accountNumber,
          account_type: account.accountType,
          ifsc: account.ifsc,
          currency,
          file_name: `${account.bank.toLowerCase().replace(/[^a-z]+/g, "-")}-${month}-statement.csv`,
          period_start: `${month}-01`,
          period_end: `${month}-${lastDayOf(month)}`,
          opening_balance: minorToMajorString(openingMinor, currency),
          closing_balance: minorToMajorString(printedClosingMinor, currency),
          parser_name: source.parserName,
          parser_version: source.parserVersion,
          transactions,
        },
        source: source.source,
        actorId: owner.id,
        db,
      });

      insertedLines += result.inserted;
      skippedLines += result.skipped;
      if (result.validation.status === "passed") passedStatements += 1;
      else failedStatements += 1;
      openingMinor = printedClosingMinor;
    });
  }
}

/* --------------------------- review decisions --------------------------- */

function pickTransaction(narration: string, status: string, clientKey?: string): TransactionRow | null {
  return (
    (db
      .prepare(
        `SELECT * FROM transactions WHERE firm_id = @firmId AND review_status = @status
         AND narration LIKE @like AND (@clientId IS NULL OR client_id = @clientId)
         ORDER BY posted_on DESC LIMIT 1`,
      )
      .get({
        firmId: firm.id,
        status,
        like: `%${narration}%`,
        clientId: clientKey ? clientIds.get(clientKey) ?? null : null,
      }) as TransactionRow | undefined) ?? null
  );
}

const categories = listCategories(firm.id, db);
const categoryByName = new Map(categories.map((row) => [row.name, row]));
const suppliers = categoryByName.get("Suppliers & inventory");
const rawMaterial = suppliers
  ? categories.find((row) => row.parent_id === suppliers.id && row.name === "Raw material")
  : undefined;

const decisions: string[] = [];

/** A big round rent the rules are sure about still needs a human before it is booked. */
const flaggedRent = pickTransaction("RENT WAREHOUSE ANDHERI", "flagged");
if (flaggedRent) {
  applyCorrection(
    firm.id,
    {
      transactionId: flaggedRent.id,
      actorId: owner.id,
      categoryId: flaggedRent.category_id,
      subCategoryId: flaggedRent.sub_category_id,
      action: "approved",
      note: "Agreed with the leave-and-licence deed for the Andheri warehouse. Booking it.",
    },
    db,
  );
  decisions.push(`approved flagged rent ₹${Math.round(flaggedRent.debit_minor / 100).toLocaleString("en-IN")}`);
}

/**
 * The recurring supplier line no rule knows. Categorising it learns a client-scoped rule,
 * which the re-run below then applies to the other months — that is the "the firm gets
 * faster with every review" claim, made visible.
 */
const yarn =
  pickTransaction("SABLE FABRICS", "pending", "kavya") ?? pickTransaction("SABLE FABRICS", "auto", "kavya");
if (yarn && suppliers) {
  applyCorrection(
    firm.id,
    {
      transactionId: yarn.id,
      actorId: owner.id,
      categoryId: suppliers.id,
      subCategoryId: rawMaterial?.id ?? null,
      action: "recategorised",
      note: "Yarn purchase against Sable Fabrics invoices. Save the pattern.",
      learnRule: true,
      ruleScope: "client",
    },
    db,
  );
  decisions.push("recategorised a fabric purchase and learned a client rule");
}
/** Re-runs the rules for that client only, so the pattern is seen catching its own months. */
const caught = reapplyRules(firm.id, { clientId: yarn?.client_id ?? null }, db);
if (caught > 0) decisions.push(`the learned rule classified ${caught} more line(s)`);

/** A branch cheque that is really money moved between the owner's own accounts. */
const branchCheque = pickTransaction("CHQ NO 558210", "pending");
if (branchCheque) {
  applyCorrection(
    firm.id,
    {
      transactionId: branchCheque.id,
      actorId: owner.id,
      markTransfer: true,
      action: "marked_transfer",
      note: "Cheque drawn on the current account and paid into the proprietor's savings.",
    },
    db,
  );
  decisions.push("marked a branch cheque as an own-account transfer");
}

/* --------------------------------- Ask AI --------------------------------- */

const QUESTIONS = [
  { question: "How much did I spend on rent this financial year?", clientId: "sunrise" },
  { question: "Total expenses last month", clientId: "sunrise" },
  { question: "Biggest expense this financial year", clientId: "blueground" },
  { question: "Month-wise income and expense", clientId: "blueground" },
  { question: "Show self transfers in October", clientId: "sunrise" },
  { question: "How much have I paid Sable Fabrics?", clientId: "kavya" },
  { question: "Which months are missing?", clientId: "kavya" },
  /* Firm-wide, because the CA is asking across the whole practice. */
  { question: "What still needs review?", clientId: null },
  /* Kept so the guardrail is on screen: the agent refuses to guess the future. */
  { question: "Will my expenses cross ten lakh next quarter?", clientId: null },
];

let answered = 0;
for (const entry of QUESTIONS) {
  const result = askAgent({
    firmId: firm.id,
    question: entry.question,
    clientId: entry.clientId ? clientIds.get(entry.clientId) ?? null : null,
    actorId: owner.id,
    currency,
    db,
  });
  if (result.status === "answered") answered += 1;
}

/* --------------------------------- summary --------------------------------- */

type CountedTable =
  | "clients"
  | "accounts"
  | "statements"
  | "transactions"
  | "rules"
  | "review_actions"
  | "agent_queries";

function count(table: CountedTable): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE firm_id = ?`).get(firm.id) as { c: number }).c;
}

function reviewCount(status: string): number {
  return (
    db
      .prepare("SELECT COUNT(*) AS c FROM transactions WHERE firm_id = ? AND review_status = ?")
      .get(firm.id, status) as { c: number }
  ).c;
}

function countOtherThan(status: string): number {
  return (
    db.prepare("SELECT COUNT(*) AS c FROM clients WHERE firm_id = ? AND status <> ?").get(firm.id, status) as {
      c: number;
    }
  ).c;
}

console.log("CA Assist demo ledger");
console.log("---------------------");
console.log(`Suite workspace   ${organization.name} (${resolveDbPath()})`);
console.log(`Firm              ${firm.name} [${firm.id}] in ${currency}, ${firm.timezone}`);
console.log(`CA database       ${resolveCaDbPath()}`);
console.log(`Clients           ${count("clients")} (${count("clients") - countOtherThan("active")} active, ${countOtherThan("active")} not active)`);
console.log(`Accounts          ${count("accounts")} (numbers masked to the last 4 digits)`);
console.log(`Statements        ${count("statements")} — ${passedStatements} balance-checked, ${failedStatements} with an open balance error`);
console.log(`Transactions      ${count("transactions")} lines (${insertedLines} written by this run${skippedLines > 0 ? `, ${skippedLines} duplicate line(s) skipped` : ""})`);
console.log(`Classification    auto ${reviewCount("auto")} · needs review ${reviewCount("pending")} · flagged ${reviewCount("flagged")} · reviewed by a human ${reviewCount("reviewed")}`);
console.log(`Rules             ${count("rules")} · review decisions ${count("review_actions")} · Ask AI queries ${count("agent_queries")} (${answered} answered)`);
if (decisions.length > 0) console.log(`Decisions         ${decisions.join(" · ")}`);
console.log("");
console.log("Open the app at /ca — sign in with the suite demo account.");
closeCaDatabase();
