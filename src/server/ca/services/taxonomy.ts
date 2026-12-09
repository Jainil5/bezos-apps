import { caTransaction, getCaDb, type Db } from "@/server/ca/connection";
import {
  getCategory,
  deleteRule,
  insertCategory,
  insertRule,
  recordCaAudit,
  setCategoryActive,
  type CategoryRow,
  type RuleRow,
} from "@/server/ca/repositories/ledger";

/**
 * The chart of accounts and the rule book.
 *
 * Both are editable, because the product's claim is that the AI chooses from the firm's
 * own list rather than inventing one: a head that does not exist here cannot be applied
 * to a transaction, and a rule the CA can read is the only reason a 92%-confidence
 * answer is defensible in front of a client.
 */

export const CATEGORY_GROUPS = ["income", "expense", "transfer", "asset", "liability"];
export const RULE_FIELDS = ["narration", "merchant", "reference"];

export function addCategory(
  firmId: string,
  input: { name: string; grp?: string; parentId?: string | null },
  actorId?: string | null,
  db: Db = getCaDb(),
): CategoryRow {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 120);
  if (name.length < 2) throw new Error("Give the head a name of at least two characters");
  if (input.parentId) {
    const parent = getCategory(firmId, input.parentId, db);
    if (!parent) throw new Error("Choose the head this sub-category belongs to");
    if (parent.parent_id) throw new Error("CA Assist keeps the chart two levels deep");
    const grp = parent.grp;
    return caTransaction(() => {
      const created = insertCategory(firmId, { name, grp, parentId: parent.id }, db);
      recordCaAudit(firmId, {
        actorId: actorId ?? null,
        action: "category.created",
        entityType: "category",
        entityId: created.id,
        metadata: { name, parent: parent.name, grp },
      }, db);
      return created;
    }, db);
  }
  const grp = (input.grp ?? "").trim();
  if (!CATEGORY_GROUPS.includes(grp)) throw new Error("Choose a group: income, expense, transfer, asset or liability");
  return caTransaction(() => {
    const created = insertCategory(firmId, { name, grp }, db);
    recordCaAudit(firmId, {
      actorId: actorId ?? null,
      action: "category.created",
      entityType: "category",
      entityId: created.id,
      metadata: { name, grp },
    }, db);
    return created;
  }, db);
}

/** Retiring a head keeps the transactions that used it; deleting would rewrite history. */
export function retireCategory(
  firmId: string,
  categoryId: string,
  active: boolean,
  actorId?: string | null,
  db: Db = getCaDb(),
): void {
  const category = getCategory(firmId, categoryId, db);
  if (!category) throw new Error("Category not found in this firm's chart of accounts");
  caTransaction(() => {
    setCategoryActive(firmId, categoryId, active, db);
    recordCaAudit(firmId, {
      actorId: actorId ?? null,
      action: active ? "category.reactivated" : "category.retired",
      entityType: "category",
      entityId: categoryId,
      metadata: { name: category.name },
    }, db);
  }, db);
}

export interface RuleFormInput {
  clientId?: string | null;
  pattern: string;
  field?: string;
  categoryId?: string | null;
  subCategoryId?: string | null;
  markTransfer?: boolean;
  confidencePercent?: number;
}

export function addRule(
  firmId: string,
  input: RuleFormInput,
  actorId?: string | null,
  db: Db = getCaDb(),
): { rule: RuleRow; existed: boolean } {
  const pattern = input.pattern.trim().toUpperCase();
  if (pattern.length < 3) throw new Error("A rule needs at least three characters to match on");
  const field = RULE_FIELDS.includes(input.field ?? "") ? input.field! : "narration";
  const percent = input.confidencePercent ?? 95;
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new Error("Confidence is a percentage between 0 and 100");
  }
  if (input.categoryId) {
    const category = getCategory(firmId, input.categoryId, db);
    if (!category) throw new Error("Choose a category from the chart of accounts");
    if (category.parent_id) throw new Error("Pick the main head; the sub-category goes in its own field");
  }
  if (input.subCategoryId) {
    const sub = getCategory(firmId, input.subCategoryId, db);
    if (!sub) throw new Error("That sub-category does not exist in this firm");
    if (sub.parent_id !== input.categoryId) throw new Error("That sub-category does not belong to the chosen head");
  }
  if (!input.categoryId && !input.markTransfer) {
    throw new Error("Say what the rule should do: set a category, or mark the line as a transfer");
  }
  const clientId = input.clientId ?? null;
  const duplicate = db
    .prepare(
      `SELECT id FROM rules WHERE firm_id = ? AND pattern = ? AND field = ? AND (client_id IS ? OR client_id = ?)`,
    )
    .get(firmId, pattern, field, clientId, clientId) as { id: string } | undefined;
  return caTransaction(() => {
    const rule = insertRule(
      firmId,
      {
        clientId,
        pattern,
        field,
        categoryId: input.categoryId ?? null,
        subCategoryId: input.subCategoryId ?? null,
        markTransfer: input.markTransfer ?? false,
        confidenceBps: Math.round(percent * 100),
        origin: "manual",
        createdBy: actorId ?? null,
      },
      db,
    );
    recordCaAudit(firmId, {
      actorId: actorId ?? null,
      action: "rule.created",
      entityType: "rule",
      entityId: rule.id,
      metadata: {
        pattern,
        field,
        category: rule.category_id ? categoryName(db, firmId, rule.category_id) : null,
        sub_category: rule.sub_category_id ? categoryName(db, firmId, rule.sub_category_id) : null,
        transfers_only: rule.mark_transfer === 1 && !rule.category_id,
        scope: clientId ?? "firm-wide",
        confidence_bps: rule.confidence_bps,
      },
    }, db);
    return { rule, existed: Boolean(duplicate) };
  }, db);
}

export function removeRule(
  firmId: string,
  ruleId: string,
  actorId?: string | null,
  db: Db = getCaDb(),
): void {
  const existing = db
    .prepare("SELECT * FROM rules WHERE firm_id = ? AND id = ?")
    .get(firmId, ruleId) as RuleRow | undefined;
  if (!existing) throw new Error("Rule not found in this firm");
  caTransaction(() => {
    deleteRule(firmId, ruleId, db);
    recordCaAudit(firmId, {
      actorId: actorId ?? null,
      action: "rule.deleted",
      entityType: "rule",
      entityId: ruleId,
      metadata: { pattern: existing.pattern, origin: existing.origin, hits: existing.hit_count },
    }, db);
  }, db);
}

function categoryName(db: Db, firmId: string, categoryId: string): string {
  return getCategory(firmId, categoryId, db)?.name ?? "expense";
}
