import { getCaDb, caTransaction, type Db } from "@/server/ca/connection";
import {
  getFirmByOrganization,
  insertCategory,
  insertFirm,
  insertRule,
  listCategories,
  listCaAudit,
  listRules,
  recordCaAudit,
  updateFirmSettings,
  upsertFirmUser,
  type AuditRow,
  type FirmRow,
} from "@/server/ca/repositories/ledger";

/**
 * A firm is the CA Assist tenant. It is created lazily the first time a signed-in
 * suite organization opens the app, so the demo never needs a second registration
 * screen, while the SaaS boundary (firm -> clients -> accounts) stays intact.
 *
 * The chart of accounts below is the only list the categoriser and the agent are
 * allowed to use. A fixed list is what makes "AI sorted my books" verifiable: the
 * answer is always one of these rows, never a free-text invention.
 */

export interface ChartGroup {
  name: string;
  grp: "income" | "expense" | "transfer" | "asset" | "liability";
  children?: string[];
}

export const CA_CHART_OF_ACCOUNTS: ChartGroup[] = [
  /* income */
  {
    name: "Business income",
    grp: "income",
    children: [
      "UPI receipts",
      "Card receipts",
      "NEFT/RTGS receipts",
      "Cash deposit",
      "Online payment received",
      "Cash sale",
    ],
  },
  { name: "Interest income", grp: "income", children: ["Bank interest", "FD interest"] },
  {
    name: "Refunds & reimbursements",
    grp: "income",
    children: ["GST refund", "Income tax refund", "Cashback & rewards"],
  },
  {
    name: "Capital introduced",
    grp: "income",
    children: ["Owner capital", "Loan received", "Investor funds"],
  },
  { name: "Other income", grp: "income", children: ["Miscellaneous receipts"] },

  /* expense */
  {
    name: "Rent & premises",
    grp: "expense",
    children: ["Office rent", "Warehouse rent", "Maintenance", "Electricity", "Water & society"],
  },
  { name: "Salaries & staff", grp: "expense", children: ["Salary", "Stipend", "Bonus", "Staff advance"] },
  {
    name: "Suppliers & inventory",
    grp: "expense",
    children: ["Raw material", "Finished goods", "Freight & logistics", "Packaging"],
  },
  { name: "Marketing", grp: "expense", children: ["Digital ads", "Print & hoardings", "Sponsorship"] },
  { name: "Utilities & telecom", grp: "expense", children: ["Internet", "Telephone", "Courier"] },
  {
    name: "Banking & finance",
    grp: "expense",
    children: ["Bank charges", "Payment gateway fees", "Interest paid", "Locker rent"],
  },
  {
    name: "Software & subscriptions",
    grp: "expense",
    children: ["SaaS subscriptions", "Domains & hosting", "Payments apps"],
  },
  { name: "Professional fees", grp: "expense", children: ["Legal", "Audit & tax", "Consulting"] },
  { name: "Travel & vehicle", grp: "expense", children: ["Fuel", "Flights & hotels", "Cab", "Vehicle service"] },
  {
    name: "Personal / non-business",
    grp: "expense",
    children: ["Personal expense", "Not for business"],
  },

  /* transfer — never counted as income or expense */
  {
    name: "Inter-account transfer",
    grp: "transfer",
    children: ["Own account transfer", "Cheque to self", "Fund to broker", "Wallet top-up"],
  },
  { name: "Cash movement", grp: "transfer", children: ["ATM withdrawal", "Cash to vault"] },
  { name: "Tax paid", grp: "transfer", children: ["TDS paid", "GST paid", "Advance tax"] },
  { name: "Loan repayment", grp: "transfer", children: ["EMI", "Principal repayment"] },

  /* asset / liability */
  { name: "Fixed asset purchase", grp: "asset", children: ["Equipment", "Vehicles", "Furniture"] },
  { name: "Investment", grp: "asset", children: ["Mutual fund", "FD purchase"] },
  { name: "Credit card bill", grp: "liability", children: ["Card payment"] },
];

/** Narration keywords that mean "money moved between the client's own accounts". */
export const TRANSFER_HINTS = [
  "SELF Transfer",
  "Transfer to own",
  "Fund transfer",
  "Cheque to self",
  "Neft to own",
  "Rtgs to own",
  "Imps to own",
  "To own account",
  "From own account",
  "Cash withdrawal",
  "Atm",
  "Cash deposit",
  "Wallet top-up",
  "Internal transfer",
  "Between own",
];

/**
 * Narration patterns every firm starts with, written as real rows in the rules table
 * rather than hidden code. Two reasons: the CA can see exactly why a line was sorted
 * the way it was, and can edit or delete any of them. Confidence below the firm's
 * threshold sends the line to the review queue instead of the books.
 */
export interface BuiltinRule {
  pattern: string;
  category: string;
  sub?: string;
  confidence: number;
  transfer?: boolean;
}

export const CA_BUILTIN_RULES: BuiltinRule[] = [
  { pattern: "SALARY", category: "Salaries & staff", sub: "Salary", confidence: 9200 },
  { pattern: "PAYROLL", category: "Salaries & staff", sub: "Salary", confidence: 9000 },
  { pattern: "STIPEND", category: "Salaries & staff", sub: "Stipend", confidence: 8800 },
  { pattern: "OFFICE RENT", category: "Rent & premises", sub: "Office rent", confidence: 9400 },
  { pattern: "RENT", category: "Rent & premises", sub: "Office rent", confidence: 9000 },
  { pattern: "MAINTENANCE", category: "Rent & premises", sub: "Maintenance", confidence: 8200 },
  { pattern: "SOCIETY", category: "Rent & premises", sub: "Water & society", confidence: 8000 },
  { pattern: "ELECTRICITY", category: "Rent & premises", sub: "Electricity", confidence: 9000 },
  { pattern: "POWER BILL", category: "Rent & premises", sub: "Electricity", confidence: 8800 },
  { pattern: "BSES", category: "Rent & premises", sub: "Electricity", confidence: 8800 },
  { pattern: "ADPOW", category: "Rent & premises", sub: "Electricity", confidence: 8600 },
  { pattern: "INTERNET", category: "Utilities & telecom", sub: "Internet", confidence: 8800 },
  { pattern: "BROADBAND", category: "Utilities & telecom", sub: "Internet", confidence: 8800 },
  { pattern: "POSTPAID", category: "Utilities & telecom", sub: "Telephone", confidence: 8800 },
  { pattern: "COURIER", category: "Utilities & telecom", sub: "Courier", confidence: 8400 },
  { pattern: "DTDC", category: "Utilities & telecom", sub: "Courier", confidence: 8400 },
  { pattern: "GOOGLE ADS", category: "Marketing", sub: "Digital ads", confidence: 9000 },
  { pattern: "META ADS", category: "Marketing", sub: "Digital ads", confidence: 9000 },
  { pattern: "INSTAGRAM ADS", category: "Marketing", sub: "Digital ads", confidence: 9000 },
  { pattern: "AWS", category: "Software & subscriptions", sub: "SaaS subscriptions", confidence: 8800 },
  { pattern: "GOOGLE WSF", category: "Software & subscriptions", sub: "SaaS subscriptions", confidence: 9000 },
  { pattern: "ZOOM", category: "Software & subscriptions", sub: "SaaS subscriptions", confidence: 8600 },
  { pattern: "FRESHWORKS", category: "Software & subscriptions", sub: "SaaS subscriptions", confidence: 8600 },
  { pattern: "CGST", category: "Tax paid", sub: "GST paid", confidence: 9000 },
  { pattern: "SGST", category: "Tax paid", sub: "GST paid", confidence: 9000 },
  { pattern: "IGST", category: "Tax paid", sub: "GST paid", confidence: 9000 },
  { pattern: "GST PAY", category: "Tax paid", sub: "GST paid", confidence: 9000 },
  { pattern: "INCOME TAX", category: "Tax paid", sub: "Advance tax", confidence: 9000 },
  { pattern: "CHALLAN 280", category: "Tax paid", sub: "Advance tax", confidence: 9200 },
  { pattern: "TDS", category: "Tax paid", sub: "TDS paid", confidence: 8800 },
  { pattern: "EMI", category: "Loan repayment", sub: "EMI", confidence: 9000 },
  { pattern: "LOAN REPAYMENT", category: "Loan repayment", sub: "Principal repayment", confidence: 9000 },
  { pattern: "INT CR", category: "Interest income", sub: "Bank interest", confidence: 9200 },
  { pattern: "INTEREST CREDIT", category: "Interest income", sub: "Bank interest", confidence: 9400 },
  { pattern: "BANK CHARGES", category: "Banking & finance", sub: "Bank charges", confidence: 9200 },
  { pattern: "CHARGES", category: "Banking & finance", sub: "Bank charges", confidence: 8000 },
  { pattern: "PENAL", category: "Banking & finance", sub: "Bank charges", confidence: 8600 },
  { pattern: "MDR", category: "Banking & finance", sub: "Payment gateway fees", confidence: 8400 },
  { pattern: "PAYMENT GATEWAY", category: "Banking & finance", sub: "Payment gateway fees", confidence: 9000 },
  { pattern: "REFUND", category: "Refunds & reimbursements", sub: "Cashback & rewards", confidence: 8600 },
  { pattern: "REVERSAL", category: "Refunds & reimbursements", sub: "Cashback & rewards", confidence: 8400 },
  { pattern: "CASHBACK", category: "Refunds & reimbursements", sub: "Cashback & rewards", confidence: 9000 },
  { pattern: "CAPITAL INTRODUCED", category: "Capital introduced", sub: "Owner capital", confidence: 9400 },
  { pattern: "OWN CAPITAL", category: "Capital introduced", sub: "Owner capital", confidence: 9200 },
  { pattern: "LOAN DISBURS", category: "Capital introduced", sub: "Loan received", confidence: 9000 },
  { pattern: "PETROL", category: "Travel & vehicle", sub: "Fuel", confidence: 9000 },
  { pattern: "DIESEL", category: "Travel & vehicle", sub: "Fuel", confidence: 9000 },
  { pattern: "FUEL", category: "Travel & vehicle", sub: "Fuel", confidence: 8800 },
  { pattern: "IRCTC", category: "Travel & vehicle", sub: "Flights & hotels", confidence: 9000 },
  { pattern: "MAKEMYTRIP", category: "Travel & vehicle", sub: "Flights & hotels", confidence: 9000 },
  { pattern: "INDIGO", category: "Travel & vehicle", sub: "Flights & hotels", confidence: 8800 },
  { pattern: "OLA", category: "Travel & vehicle", sub: "Cab", confidence: 8400 },
  { pattern: "UBER", category: "Travel & vehicle", sub: "Cab", confidence: 8600 },
  { pattern: "ADVOCATE", category: "Professional fees", sub: "Legal", confidence: 8600 },
  { pattern: "AUDIT FEE", category: "Professional fees", sub: "Audit & tax", confidence: 9000 },
  { pattern: "SWIGGY", category: "Personal / non-business", sub: "Personal expense", confidence: 7000 },
  { pattern: "ZOMATO", category: "Personal / non-business", sub: "Personal expense", confidence: 7000 },
  { pattern: "BIGBAKET", category: "Personal / non-business", sub: "Personal expense", confidence: 7000 },
  { pattern: "CASH DEPOSIT", category: "Business income", sub: "Cash deposit", confidence: 6500 },
  /* transfers: excluded from income and expense whatever the confidence */
  { pattern: "TRANSFER TO OWN", category: "Inter-account transfer", sub: "Own account transfer", confidence: 9600, transfer: true },
  { pattern: "NEFT TO OWN", category: "Inter-account transfer", sub: "Own account transfer", confidence: 9600, transfer: true },
  { pattern: "IMPS TO OWN", category: "Inter-account transfer", sub: "Own account transfer", confidence: 9600, transfer: true },
  { pattern: "SELF TRANSFER", category: "Inter-account transfer", sub: "Own account transfer", confidence: 9600, transfer: true },
  { pattern: "CHEQUE TO SELF", category: "Inter-account transfer", sub: "Cheque to self", confidence: 9400, transfer: true },
  { pattern: "ATM CASH", category: "Cash movement", sub: "ATM withdrawal", confidence: 9400, transfer: true },
  { pattern: "CASH WITHDRAWAL", category: "Cash movement", sub: "ATM withdrawal", confidence: 9200, transfer: true },
];

/** Called from ensureFirmForOrganization, so a new firm is usable immediately. */
export function seedBuiltinRules(firmId: string, db: Db = getCaDb()): number {
  const before = listRules(firmId, db).length;
  for (const rule of CA_BUILTIN_RULES) {
    const parent = insertCategory(firmId, { name: rule.category, grp: groupOf(rule.category) }, db);
    const sub = rule.sub
      ? insertCategory(firmId, { name: rule.sub, grp: groupOf(rule.category), parentId: parent.id }, db)
      : null;
    insertRule(
      firmId,
      {
        clientId: null,
        pattern: rule.pattern,
        field: "narration",
        categoryId: parent.id,
        subCategoryId: sub?.id ?? null,
        markTransfer: rule.transfer ?? false,
        confidenceBps: rule.confidence,
        origin: "builtin",
      },
      db,
    );
  }
  return listRules(firmId, db).length - before;
}

/** Chart lookup used by the seeder and the rules UI. */
export function groupOf(categoryName: string): "income" | "expense" | "transfer" | "asset" | "liability" {
  for (const group of CA_CHART_OF_ACCOUNTS) {
    if (group.name === categoryName) return group.grp;
    if (group.children?.includes(categoryName)) return group.grp;
  }
  return "expense";
}

/**
 * Idempotent: safe to call on every request. insertCategory() returns the existing
 * row when the name already exists, so a re-run adds nothing.
 */
export function seedChartOfAccounts(firmId: string, db: Db = getCaDb()): number {
  const before = listCategories(firmId, db).length;
  for (const group of CA_CHART_OF_ACCOUNTS) {
    const parent = insertCategory(firmId, { name: group.name, grp: group.grp }, db);
    for (const child of group.children ?? []) {
      insertCategory(firmId, { name: child, grp: group.grp, parentId: parent.id }, db);
    }
  }
  return listCategories(firmId, db).length - before;
}

export interface EnsureFirmInput {
  organizationId: string;
  organizationName: string;
  currency?: string;
  user: { id: string; email: string; displayName?: string | null };
}

/** Three-letter code or INR; the schema has no CHECK on currency so validate here. */
function normaliseCurrency(value: string | undefined): string {
  const code = (value ?? "INR").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : "INR";
}

export function ensureFirmForOrganization(input: EnsureFirmInput): FirmRow {
  const db = getCaDb();
  const existing = getFirmByOrganization(input.organizationId, db);
  if (existing) {
    upsertFirmUser(
      existing.id,
      {
        externalUserId: input.user.id,
        email: input.user.email,
        displayName: input.user.displayName ?? input.user.email,
        role: "admin",
      },
      db,
    );
    return existing;
  }
  return caTransaction(() => {
    const firm = insertFirm(
      {
        externalOrganizationId: input.organizationId,
        name: `${input.organizationName.trim() || "My practice"} & Co`,
        currency: normaliseCurrency(input.currency ?? "INR"),
        confidenceThresholdBps: 8000,
      },
      db,
    );
    upsertFirmUser(
      firm.id,
      {
        externalUserId: input.user.id,
        email: input.user.email,
        displayName: input.user.displayName ?? input.user.email,
        role: "admin",
      },
      db,
    );
    seedChartOfAccounts(firm.id, db);
    seedBuiltinRules(firm.id, db);
    recordCaAudit(
      firm.id,
      { actorId: input.user.id, action: "firm.created", entityType: "firm", entityId: firm.id },
      db,
    );
    return firm;
  }, db);
}

export interface FirmSettingsPatch {
  name?: string;
  timezone?: string;
  confidenceThresholdBps?: number;
  retentionDays?: number | null;
}

/** Returns a human-readable list of what changed, for the action's notice text. */
export function updateFirm(
  firmId: string,
  patch: FirmSettingsPatch,
  actorId?: string | null,
  db: Db = getCaDb(),
): string[] {
  const applied: string[] = [];
  const settings: Parameters<typeof updateFirmSettings>[1] = {};
  if (patch.name && patch.name.trim().length >= 2) {
    settings.name = patch.name.trim();
    applied.push("firm name");
  }
  if (patch.timezone && patch.timezone.trim()) {
    settings.timezone = patch.timezone.trim();
    applied.push("timezone");
  }
  if (patch.confidenceThresholdBps !== undefined) {
    const value = Math.trunc(patch.confidenceThresholdBps);
    if (value < 0 || value > 10_000) throw new Error("Confidence threshold must be between 0 and 10000 bps");
    settings.confidence_threshold_bps = value;
    applied.push(`auto-trust threshold (${(value / 100).toFixed(0)}%)`);
  }
  if (patch.retentionDays !== undefined) {
    settings.retention_days = patch.retentionDays === null ? null : Math.max(1, Math.trunc(patch.retentionDays));
    applied.push("retention window");
  }
  if (applied.length === 0) return applied;
  caTransaction(() => {
    updateFirmSettings(firmId, settings, db);
    recordCaAudit(
      firmId,
      { actorId, action: "firm.settings_updated", entityType: "firm", entityId: firmId, metadata: settings },
      db,
    );
  }, db);
  return applied;
}

export function firmAudit(firmId: string, limit = 60, db: Db = getCaDb()): AuditRow[] {
  return listCaAudit(firmId, limit, db);
}

/**
 * Read-only summary for the suite dashboard. It deliberately does not provision a firm:
 * CA Assist lives in a second database, and a broken or missing CA file should not take
 * the dashboard down. Returns null when this workspace has not opened CA Assist yet.
 */
export function firmDashboard(organizationId: string): {
  firmId: string;
  firmName: string;
  clients: number;
  statements: number;
  pendingReview: number;
  failedStatements: number;
} | null {
  try {
    const firm = getFirmByOrganization(organizationId);
    if (!firm) return null;
    const db = getCaDb();
    const counts = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM clients WHERE firm_id = @firmId) AS clients,
           (SELECT COUNT(*) FROM statements WHERE firm_id = @firmId) AS statements,
           (SELECT COUNT(*) FROM statements WHERE firm_id = @firmId AND validation_status = 'failed') AS failed_statements,
           (SELECT COUNT(*) FROM transactions WHERE firm_id = @firmId AND review_status IN ('pending','flagged')) AS pending_review`,
      )
      .get({ firmId: firm.id }) as Record<string, number>;
    return {
      firmId: firm.id,
      firmName: firm.name,
      clients: Number(counts.clients),
      statements: Number(counts.statements),
      pendingReview: Number(counts.pending_review),
      failedStatements: Number(counts.failed_statements),
    };
  } catch {
    return null;
  }
}
