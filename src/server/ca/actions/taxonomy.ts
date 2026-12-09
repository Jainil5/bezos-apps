"use server";

import { requireCaContext } from "@/server/ca/context";
import { addCategory, addRule, removeRule, retireCategory } from "@/server/ca/services/taxonomy";
import { done, fail, checkbox, optional, returnTo, text } from "@/server/actions/common";
import { caPercent } from "@/lib/ca-display";

/** Chart-of-accounts and rule-book mutations. Validation lives in the service. */

export async function addCategoryAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/categories");
  const parentId = optional(formData, "parentId");
  let notice = "";
  try {
    const category = addCategory(
      firm.id,
      { name: text(formData, "name"), grp: text(formData, "grp"), parentId },
      actor?.id ?? null,
    );
    notice = parentId ? `${category.name} added under its head` : `${category.name} added as a ${category.grp} head`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

export async function retireCategoryAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/categories");
  const active = checkbox(formData, "active");
  let notice = "";
  try {
    retireCategory(firm.id, text(formData, "categoryId"), active, actor?.id ?? null);
    notice = active ? "Head is available again" : "Head retired — existing entries keep it";
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

export async function addRuleAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/categories");
  let notice = "";
  try {
    const scope = text(formData, "ruleScope");
    const { rule, existed } = addRule(
      firm.id,
      {
        pattern: text(formData, "pattern"),
        field: text(formData, "field"),
        categoryId: optional(formData, "categoryId"),
        subCategoryId: optional(formData, "subCategoryId"),
        markTransfer: checkbox(formData, "markTransfer"),
        confidencePercent: Number(text(formData, "confidencePercent") || "95"),
        clientId: scope === "firm" ? null : optional(formData, "clientId"),
      },
      actor?.id ?? null,
    );
    notice = existed
      ? `A rule for "${rule.pattern}" already existed — nothing was duplicated`
      : `Rule "${rule.pattern}" saved at ${caPercent(rule.confidence_bps, 0)} confidence`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

export async function deleteRuleAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/categories");
  let notice = "";
  try {
    removeRule(firm.id, text(formData, "ruleId"), actor?.id ?? null);
    notice = "Rule removed — lines it already classified are left as they are";
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}
