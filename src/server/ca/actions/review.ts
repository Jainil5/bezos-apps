"use server";

import { requireCaContext } from "@/server/ca/context";
import { applyCorrection, reapplyRules } from "@/server/ca/services/categorize";
import { recordCaAudit } from "@/server/ca/repositories/ledger";
import { done, fail, checkbox, optional, returnTo, text } from "@/server/actions/common";

/**
 * The review queue is where the product earns trust: a human decides, the decision is
 * written as an audit row, and an optional rule makes the next statement cheaper to sort.
 */

export async function reviewTransactionAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/review");
  const action = text(formData, "action") || "recategorised";
  let notice = "";
  try {
    const outcome = applyCorrection(firm.id, {
      transactionId: text(formData, "transactionId"),
      actorId: actor?.id ?? null,
      action: action === "approved" || action === "marked_transfer" ? action : "recategorised",
      categoryId: optional(formData, "categoryId"),
      subCategoryId: optional(formData, "subCategoryId"),
      markTransfer: action === "marked_transfer" || checkbox(formData, "markTransfer"),
      note: optional(formData, "note"),
      learnRule: checkbox(formData, "learnRule"),
      ruleScope: text(formData, "ruleScope") === "firm" ? "firm" : "client",
    });
    notice =
      action === "approved"
        ? "Line accepted as it stands"
        : action === "marked_transfer"
          ? "Marked as an own-account transfer — it no longer counts as income or expense"
          : `Line updated${outcome.changed.length ? ` (${outcome.changed.join(", ")})` : ""}`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

/** Re-runs the rule book over lines nobody has reviewed yet. */
export async function reapplyRulesAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/review");
  const clientId = optional(formData, "clientId");
  const statementId = optional(formData, "statementId");
  let notice = "";
  try {
    const updated = reapplyRules(firm.id, { clientId, statementId });
    recordCaAudit(firm.id, {
      actorId: actor?.id ?? null,
      action: "rules.reapplied",
      entityType: "statement",
      entityId: statementId ?? firm.id,
      metadata: { updated, clientId: clientId ?? "all clients" },
    });
    notice =
      updated === 0
        ? "No unclassified line matched an existing rule"
        : `${updated} line${updated === 1 ? "" : "s"} matched a rule and were filled in`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}
