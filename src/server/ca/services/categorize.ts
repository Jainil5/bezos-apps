import { getCaDb, type Db } from "@/server/ca/connection";
import {
  bumpRuleHit,
  getCategory,
  getTransaction,
  insertReviewAction,
  insertRule,
  listCategories,
  listRules,
  recordCaAudit,
  updateTransaction,
} from "@/server/ca/repositories/ledger";
import type { CategoryRow, RuleRow, TransactionRow } from "@/server/ca/repositories/ledger";
import { caTransaction } from "@/server/ca/connection";
import { TRANSFER_HINTS } from "@/server/ca/services/firm";

/**
 * Categorisation.
 *
 * Precedence is fixed and visible in the UI, because "who decided this" is the
 * question a CA asks first:
 *
 *   1. client rule      — this client's own confirmed pattern
 *   2. firm rule        — the practice-wide pattern (the built-ins are seeded as these)
 *   3. parser hint      — what the statement parser suggested
 *   4. nothing          — the line stays empty and waits in the review queue
 *
 * Anything that ends up below the firm's confidence threshold goes to the review
 * queue rather than into the books. A wrong guess the CA never sees is worse than an
 * empty cell.
 */

export type CategorisedBy = TransactionRow["categorised_by"];

export function isTransferNarration(row: {
  narration: string;
  merchant?: string | null;
  reference?: string | null;
  direction?: string;
}): boolean {
  if (row.direction === "self_transfer") return true;
  const haystack = `${row.narration} ${row.merchant ?? ""} ${row.reference ?? ""}`.toUpperCase();
  return TRANSFER_HINTS.some((hint) => phraseMatches(haystack, hint));
}

/**
 * Whole-phrase matching for rules and transfer hints.
 *
 * Plain `includes` is wrong on bank narrations: the builtin RENT rule matches inside
 * "CURRENT A/C", and ATM matches inside "BOTTOM". A pattern only counts when it stands as its
 * own phrase, so a rule fires on what a CA would recognise rather than on a letter sequence.
 */
function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function phraseMatches(haystack: string, needle: string): boolean {
  const pattern = needle.trim().toUpperCase();
  if (!pattern) return false;
  const text = haystack.toUpperCase();
  if (!/^[A-Z0-9]+$/.test(pattern.replace(/\s+/g, ""))) return text.includes(pattern);
  const body = escapePattern(pattern).replace(/\s+/g, "[\\s/|.-]+");
  return new RegExp(`(^|[^A-Z0-9])${body}([^A-Z0-9]|$)`).test(text);
}

interface CategoryIndex {
  parents: Map<string, CategoryRow>;
  children: Map<string, CategoryRow>;
  /** parent name -> child name -> row */
  byParent: Map<string, Map<string, CategoryRow>>;
}

function indexCategories(categories: CategoryRow[]): CategoryIndex {
  const parents = new Map<string, CategoryRow>();
  const children = new Map<string, CategoryRow>();
  const byParent = new Map<string, Map<string, CategoryRow>>();
  for (const category of categories) {
    if (category.parent_id) {
      children.set(category.name.toUpperCase(), category);
      const parent = categories.find((row) => row.id === category.parent_id);
      if (!parent) continue;
      const bucket = byParent.get(parent.name.toUpperCase()) ?? new Map<string, CategoryRow>();
      bucket.set(category.name.toUpperCase(), category);
      byParent.set(parent.name.toUpperCase(), bucket);
    } else {
      parents.set(category.name.toUpperCase(), category);
    }
  }
  return { parents, children, byParent };
}

function pairOf(
  index: CategoryIndex,
  categoryName: string,
  subName?: string,
): { category: CategoryRow; sub: CategoryRow | null } | null {
  const parent = index.parents.get(categoryName.toUpperCase());
  if (!parent) return null;
  const sub = subName ? (index.byParent.get(parent.name.toUpperCase())?.get(subName.toUpperCase()) ?? null) : null;
  return { category: parent, sub };
}

function ruleMatch(
  rules: RuleRow[],
  row: TransactionRow,
): RuleRow | null {
  /* Longest pattern first, so "OFFICE RENT" wins over "RENT". */
  const ordered = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const rule of ordered) {
    const haystack = (
      rule.field === "reference" ? (row.reference ?? "") : rule.field === "merchant" ? (row.merchant ?? "") : row.narration
    ).toUpperCase();
    if (phraseMatches(haystack, rule.pattern)) return rule;
  }
  return null;
}

export interface CategorizeStats {
  total: number;
  auto: number;
  pending: number;
  transfers: number;
  flagged: number;
  bySource: Record<CategorisedBy, number>;
}

/**
 * Categorises rows in memory and returns the patches to write. Kept separate from the
 * database write so the same logic can be unit-tested against a plain array.
 */
export function planCategorisation(
  rows: TransactionRow[],
  input: {
    firm: { confidence_threshold_bps: number };
    categories: CategoryRow[];
    rules: RuleRow[];
    clientId: string;
  },
): { patch: Pick<TransactionRow, "category_id" | "sub_category_id" | "confidence_bps" | "review_status" | "categorised_by" | "is_transfer" | "direction" | "rule_id">; reason: string }[] {
  const index = indexCategories(input.categories);
  const clientRules = input.rules.filter((rule) => rule.client_id === input.clientId);
  const firmRules = input.rules.filter((rule) => rule.client_id === null);
  const threshold = input.firm.confidence_threshold_bps;

  return rows.map((row) => {
    const matchedClient = ruleMatch(clientRules, row);
    const matchedFirm = matchedClient ? null : ruleMatch(firmRules, row);
    const matched = matchedClient ?? matchedFirm;

    /*
     * Transfers are excluded from income and expense, so they are settled first. The
     * narration hint only applies when no rule matched — a firm that has a rule for
     * "CASH DEPOSIT" means a counter receipt, not money moving between its own accounts.
     */
    const transferByRule = matched?.mark_transfer === 1;
    const transfer = transferByRule || (!matched && isTransferNarration(row));

    if (transfer) {
      const matchedPair = matched?.category_id
        ? findCategory(input.categories, matched.category_id)
        : null;
      const pair = matchedPair ?? (/(CASH|ATM)/.test(row.narration.toUpperCase())
        ? pairOf(index, "Cash movement", "ATM withdrawal")
        : pairOf(index, "Inter-account transfer", "Own account transfer"));
      const ruleSub = matched?.sub_category_id
        ? categoriesById(input.categories, matched.sub_category_id)
        : null;
      return {
        reason: transferByRule ? "transfer rule" : "built-in transfer hint",
        patch: {
          category_id: pair?.category.id ?? null,
          sub_category_id: (ruleSub && ruleSub.parent_id === pair?.category.id ? ruleSub.id : null) ?? pair?.sub?.id ?? null,
          confidence_bps: 9500,
          review_status: "auto",
          categorised_by: matched ? (matchedClient ? "client_rule" : "firm_rule") : "firm_rule",
          is_transfer: 1,
          direction: "self_transfer",
          rule_id: matched?.id ?? null,
        },
      };
    }

    let category: { category: CategoryRow; sub: CategoryRow | null } | null = null;
    let confidence = row.confidence_bps ?? 0;
    let source: CategorisedBy = "unset";
    let reason = "no pattern matched";

    /* 1 + 2. rules, client scope before firm scope. */
    if (matched?.category_id) {
      const direct = findCategory(input.categories, matched.category_id);
      if (direct) {
        /* A rule may point at a sub-category as well, which is what the drill-down reads. */
        const named = matched.sub_category_id
          ? categoriesById(input.categories, matched.sub_category_id)
          : null;
        const sub = named && named.parent_id === direct.category.id ? named : null;
        category = { category: direct.category, sub: sub ?? direct.sub };
        confidence = matched.confidence_bps ?? 9900;
        source = matchedClient ? "client_rule" : "firm_rule";
        reason = `rule "${matched.pattern}"`;
      }
    }

    /* 3. the parser's own suggestion, kept on the row from ingest. */
    if (!category && row.category_id && row.categorised_by === "parser") {
      const hinted = findCategory(input.categories, row.category_id);
      if (hinted) {
        category = hinted;
        confidence = Math.max(row.confidence_bps ?? 0, 6000);
        source = "parser";
        reason = "parser suggestion";
      }
    }

    /* 4. nothing matched: the line stays empty and goes to the review queue. */

    if (!category) {
      return {
        reason,
        patch: {
          category_id: null,
          sub_category_id: null,
          confidence_bps: row.confidence_bps,
          review_status: "pending",
          categorised_by: "unset",
          is_transfer: 0,
          direction: row.direction,
          rule_id: null,
        },
      };
    }

    const suspicious = isSuspicious(row, category.category, confidence);
    return {
      reason,
      patch: {
        category_id: category.category.id,
        sub_category_id: category.sub?.id ?? null,
        confidence_bps: confidence,
        review_status: suspicious ? "flagged" : confidence >= threshold ? "auto" : "pending",
        categorised_by: source,
        is_transfer: 0,
        direction: row.direction,
        rule_id: matched?.id ?? null,
      },
    };
  });
}

/**
 * A line the rules are confident about, but which is too big and too round to wave
 * through unexamined. Below-threshold lines are already waiting for a human, so this
 * only fires on what would otherwise be auto-posted.
 */
function isSuspicious(row: TransactionRow, category: CategoryRow, confidence: number): boolean {
  if (confidence < 9000) return false;
  const amount = Math.max(row.debit_minor, row.credit_minor);
  const round = amount % 5_000_000 === 0; // an exact ₹50,000 multiple
  if (amount >= 20_000_000 && round) return true; // ₹2,00,000+ landing on a round figure
  return category.grp === "expense" && amount >= 50_000_000; // ₹5,00,000 single expense
}

function findCategory(
  categories: CategoryRow[],
  id: string,
): { category: CategoryRow; sub: CategoryRow | null } | null {
  const row = categories.find((candidate) => candidate.id === id);
  if (!row) return null;
  if (!row.parent_id) return { category: row, sub: null };
  const parent = categories.find((candidate) => candidate.id === row.parent_id);
  if (!parent) return { category: row, sub: null };
  return { category: parent, sub: row };
}

function categoriesById(categories: CategoryRow[], id: string): CategoryRow | null {
  return categories.find((candidate) => candidate.id === id) ?? null;
}

/* --------------------------------- writes -------------------------------- */

export function categorizeStatement(
  firmId: string,
  statementId: string,
  db: Db = getCaDb(),
): CategorizeStats {
  const statement = db
    .prepare("SELECT * FROM statements WHERE firm_id = ? AND id = ?")
    .get(firmId, statementId) as { client_id: string } | undefined;
  if (!statement) throw new Error("Statement not found in this firm");
  const firm = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId) as {
    confidence_threshold_bps: number;
  };
  const rows = db
    .prepare("SELECT * FROM transactions WHERE firm_id = ? AND statement_id = ? ORDER BY posted_on, COALESCE(source_line, 0)")
    .all(firmId, statementId) as TransactionRow[];
  const plans = planCategorisation(rows, {
    firm,
    categories: listCategories(firmId, db),
    rules: listRules(firmId, db),
    clientId: statement.client_id,
  });
  const stats: CategorizeStats = {
    total: rows.length,
    auto: 0,
    pending: 0,
    transfers: 0,
    flagged: 0,
    bySource: { client_rule: 0, firm_rule: 0, parser: 0, manual: 0, unset: 0 },
  };
  caTransaction(() => {
    rows.forEach((row, position) => {
      const plan = plans[position];
      updateTransaction(firmId, row.id, plan.patch, db);
      if (plan.patch.rule_id) bumpRuleHit(plan.patch.rule_id, db);
      stats.bySource[plan.patch.categorised_by] += 1;
      if (plan.patch.review_status === "auto") stats.auto += 1;
      if (plan.patch.review_status === "pending") stats.pending += 1;
      if (plan.patch.review_status === "flagged") stats.flagged += 1;
      if (plan.patch.is_transfer === 1) stats.transfers += 1;
    });
  }, db);
  return stats;
}

/**
 * Re-applies rules to rows that are still unclassified. Never touches a row a human
 * has already reviewed, so an approved classification survives a rule change.
 */
export function reapplyRules(
  firmId: string,
  options: { clientId?: string | null; statementId?: string | null; limit?: number } = {},
  db: Db = getCaDb(),
): number {
  const clauses = ["firm_id = @firmId", "review_status IN ('pending','auto')", "category_id IS NULL"];
  const values: Record<string, unknown> = { firmId };
  if (options.clientId) {
    clauses.push("client_id = @clientId");
    values.clientId = options.clientId;
  }
  if (options.statementId) {
    clauses.push("statement_id = @statementId");
    values.statementId = options.statementId;
  }
  values.limit = options.limit ?? 5000;
  const rows = db
    .prepare(`SELECT * FROM transactions WHERE ${clauses.join(" AND ")} LIMIT @limit`)
    .all(values) as TransactionRow[];
  if (rows.length === 0) return 0;

  const firm = db.prepare("SELECT * FROM firms WHERE id = ?").get(firmId) as {
    confidence_threshold_bps: number;
  };
  let updated = 0;
  caTransaction(() => {
    const categories = listCategories(firmId, db);
    const rules = listRules(firmId, db);
    const byClient = new Map<string, TransactionRow[]>();
    for (const row of rows) {
      const bucket = byClient.get(row.client_id) ?? [];
      bucket.push(row);
      byClient.set(row.client_id, bucket);
    }
    for (const [clientId, bucket] of byClient) {
      const plans = planCategorisation(bucket, { firm, categories, rules, clientId });
      bucket.forEach((row, position) => {
        const plan = plans[position];
        if (!plan.patch.category_id) return;
        updateTransaction(firmId, row.id, plan.patch, db);
        if (plan.patch.rule_id) bumpRuleHit(plan.patch.rule_id, db);
        updated += 1;
      });
    }
  }, db);
  return updated;
}

export interface CorrectionInput {
  transactionId: string;
  actorId?: string | null;
  categoryId?: string | null;
  subCategoryId?: string | null;
  markTransfer?: boolean;
  action?: "recategorised" | "approved" | "rejected" | "marked_transfer";
  note?: string | null;
  /** Save the narration pattern as a rule so the next statement sorts itself. */
  learnRule?: boolean;
  ruleScope?: "client" | "firm";
}

export function applyCorrection(
  firmId: string,
  input: CorrectionInput,
  db: Db = getCaDb(),
): { ruleId: string | null; changed: string[] } {
  const row = getTransaction(firmId, input.transactionId, db);
  if (!row) throw new Error("Transaction not found in this firm");
  const changed: string[] = [];
  const before = {
    category_id: row.category_id,
    sub_category_id: row.sub_category_id,
    review_status: row.review_status,
    is_transfer: row.is_transfer,
  };

  if (input.markTransfer) {
    changed.push("marked as own-account transfer");
  } else if (input.categoryId) {
    const category = getCategory(firmId, input.categoryId, db);
    if (!category) throw new Error("Category not found in this firm's chart of accounts");
    if (input.subCategoryId) {
      const sub = getCategory(firmId, input.subCategoryId, db);
      if (!sub) throw new Error("Sub-category not found in this firm's chart of accounts");
      if (sub.parent_id !== category.id) throw new Error("That sub-category does not belong to the chosen category");
    }
    changed.push("category set");
  } else if (input.action === "approved") {
    changed.push("accepted as-is");
  } else {
    throw new Error("Choose a category, or mark the line as a transfer");
  }

  const patch: Partial<TransactionRow> = {
    review_status: "reviewed",
    categorised_by: "manual",
    confidence_bps: 10_000,
  };
  if (input.markTransfer) {
    patch.is_transfer = 1;
    patch.direction = "self_transfer";
  } else if (input.categoryId) {
    patch.category_id = input.categoryId ?? null;
    patch.sub_category_id = input.subCategoryId ?? null;
    patch.is_transfer = 0;
  }

  let ruleId: string | null = null;
  caTransaction(() => {
    updateTransaction(firmId, input.transactionId, patch, db);
    insertReviewAction(
      firmId,
      {
        transactionId: input.transactionId,
        actorId: input.actorId ?? null,
        action: input.action ?? "recategorised",
        oldValue: before,
        newValue: { ...before, ...patch },
        note: input.note ?? null,
      },
      db,
    );
    if (input.learnRule && input.categoryId) {
      const pattern = learnPattern(row);
      if (pattern) {
        const rule = insertRule(
          firmId,
          {
            clientId: input.ruleScope === "firm" ? null : row.client_id,
            pattern,
            field: "narration",
            categoryId: input.categoryId,
            subCategoryId: input.subCategoryId ?? null,
            origin: "learned",
            createdBy: input.actorId ?? null,
          },
          db,
        );
        ruleId = rule.id;
        changed.push(`learned rule "${pattern}"`);
      }
    }
    recordCaAudit(
      firmId,
      {
        actorId: input.actorId ?? null,
        action: "transaction.corrected",
        entityType: "transaction",
        entityId: input.transactionId,
        metadata: { changed, learn_rule: Boolean(input.learnRule) },
      },
      db,
    );
  }, db);
  return { ruleId, changed };
}

/**
 * Turns a corrected narration into the narrowest pattern that still catches it. Longest
 * distinctive token first, so "UPI/SWIGGY LTD/…" learns SWIGGY, not UPI.
 */
export function learnPattern(row: TransactionRow): string | null {
  const source = `${row.merchant ?? ""} ${row.narration}`.toUpperCase();
  const noise = /^(UPI|POS|NEFT|RTGS|IMPS|ATM|CASH|PAYMENT|TXN|REF|FROM|TO|VIA|BY|DR|CR|SELF|OWN|BANK|LIMITED|LTD|PRIVATE|PVT|TECHNOLOGIES|SERVICES|INDIA)$/;
  const tokens = source
    .split(/[^A-Z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 4 && !/^\d+$/.test(token) && !noise.test(token));
  const best = tokens.sort((a, b) => b.length - a.length)[0];
  if (best) return best.slice(0, 60);
  const fallback = row.narration.toUpperCase().replace(/\s+/g, " ").trim();
  return fallback ? fallback.slice(0, 60) : null;
}
