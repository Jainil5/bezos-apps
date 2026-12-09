"use server";

import { requireCaContext } from "@/server/ca/context";
import { saveAccount, saveClient, setClientStatus } from "@/server/ca/services/clients";
import { done, fail, optional, returnTo, text } from "@/server/actions/common";

/**
 * Client and account mutations. Each one resolves the firm from the session, so a
 * request can never write into another practice's portfolio, and each one ends with an
 * audit row written by the service.
 */

export async function saveClientAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/clients");
  const id = optional(formData, "clientId");
  let notice = "";
  try {
    const client = saveClient(
      firm.id,
      {
        id,
        name: text(formData, "name"),
        entityType: text(formData, "entityType") || "company",
        gstin: optional(formData, "gstin"),
        pan: optional(formData, "pan"),
        businessDescription: optional(formData, "businessDescription"),
        notes: optional(formData, "notes"),
        status: text(formData, "status") || "active",
      },
      actor?.id ?? null,
    );
    notice = id ? `${client.name} updated` : `${client.name} added to the portfolio`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

export async function setClientStatusAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/clients");
  let notice = "";
  try {
    const client = setClientStatus(firm.id, text(formData, "clientId"), text(formData, "status"), actor?.id ?? null);
    notice = `${client.name} marked ${client.status}`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}

export async function saveAccountAction(formData: FormData): Promise<void> {
  const { firm, actor } = await requireCaContext();
  const back = returnTo(formData, "/ca/clients");
  let notice = "";
  try {
    const account = saveAccount(
      firm.id,
      {
        id: optional(formData, "accountId"),
        clientId: text(formData, "clientId"),
        bankName: text(formData, "bankName"),
        accountNumber: optional(formData, "accountNumber"),
        accountType: text(formData, "accountType") || "current",
        ifsc: optional(formData, "ifsc"),
        notes: optional(formData, "notes"),
        status: text(formData, "status") || "active",
      },
      actor?.id ?? null,
    );
    notice = `${account.bank_name} ****${account.account_masked ?? ""} saved`;
  } catch (error) {
    fail(back, error);
  }
  done(back, notice);
}
