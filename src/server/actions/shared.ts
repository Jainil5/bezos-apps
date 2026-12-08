"use server";

import { z } from "zod";
import { requireOrganization } from "@/server/session";
import {
  createSharedCustomer,
  importCustomersFromCsv,
  mergeCustomers,
  updateSharedCustomer,
} from "@/server/services/customers";
import { updateOrganizationSettings } from "@/server/services/organization";
import { createCompanyRecord, updateCompanyRecord } from "@/server/services/companies";
import {
  createBranch,
  createProduct,
  setBranchActive,
  updateProduct,
} from "@/server/repositories/shared";
import {
  createTaxRate,
  upsertInvoiceSettings,
  upsertSequence,
} from "@/server/repositories/invoicer";
import { parseMoneyToMinor } from "@/lib/money";
import {
  checkbox,
  done,
  fail,
  integer,
  optional,
  returnTo,
  text,
} from "./common";

const customerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required"),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  companyName: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export async function createCustomerAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  let duplicates = 0;
  try {
    const parsed = customerSchema.parse({
      name: text(formData, "name"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      companyName: text(formData, "companyName"),
      notes: text(formData, "notes"),
    });
    const result = createSharedCustomer(
      organization.id,
      {
        name: parsed.name,
        email: parsed.email || null,
        phone: parsed.phone || null,
        companyName: parsed.companyName || null,
        companyId: optional(formData, "companyId"),
        notes: parsed.notes || null,
      },
      {
        userId: user.id,
        sourceApp: text(formData, "sourceApp") || "suite",
        allowDuplicates: checkbox(formData, "allowDuplicates"),
      },
    );
    duplicates = result.duplicates.length;
  } catch (error) {
    fail(back, error);
  }
  done(
    back,
    duplicates > 0
      ? "A matching customer already exists. Open it instead, or tick “create anyway”."
      : "Customer added",
  );
}

export async function updateCustomerAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  try {
    const parsed = customerSchema.parse({
      name: text(formData, "name"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      companyName: text(formData, "companyName"),
      notes: text(formData, "notes"),
    });
    updateSharedCustomer(
      organization.id,
      text(formData, "customerId"),
      {
        name: parsed.name,
        email: parsed.email || null,
        phone: parsed.phone || null,
        companyName: parsed.companyName || null,
        companyId: optional(formData, "companyId"),
        notes: parsed.notes || null,
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Customer updated");
}

export async function mergeCustomersAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  try {
    mergeCustomers(
      organization.id,
      text(formData, "sourceId"),
      text(formData, "targetId"),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Customers merged. Every app now points at the surviving record.");
}

export async function importCustomersCsvAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/contacts");
  let summary = "";
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new Error("Choose a CSV file to import");
    }
    const result = importCustomersFromCsv(organization.id, await file.text(), {
      userId: user.id,
    });
    summary = `Imported ${result.created} customer(s), skipped ${result.skipped}.`;
    if (result.errors.length > 0) {
      summary += ` ${result.errors.slice(0, 3).join(" ")}`;
    }
  } catch (error) {
    fail(back, error);
  }
  done(back, summary);
}

const productSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().trim().optional(),
  type: z.string().trim().min(1),
  sku: z.string().trim().optional(),
  price: z.string().trim().min(1, "Enter a default price"),
});

export async function createProductAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/products");
  try {
    const parsed = productSchema.parse({
      name: text(formData, "name"),
      description: text(formData, "description"),
      type: text(formData, "type") || "service",
      sku: text(formData, "sku"),
      price: text(formData, "price"),
    });
    createProduct(organization.id, {
      name: parsed.name,
      description: parsed.description || null,
      type: parsed.type,
      sku: parsed.sku || null,
      defaultPriceMinor: parseMoneyToMinor(parsed.price, organization.currency),
      currency: organization.currency,
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Product or service added");
}

export async function updateProductAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/products");
  try {
    const parsed = productSchema.parse({
      name: text(formData, "name"),
      description: text(formData, "description"),
      type: text(formData, "type") || "service",
      sku: text(formData, "sku"),
      price: text(formData, "price"),
    });
    updateProduct(organization.id, text(formData, "productId"), {
      name: parsed.name,
      description: parsed.description || null,
      type: parsed.type,
      sku: parsed.sku || null,
      defaultPriceMinor: parseMoneyToMinor(parsed.price, organization.currency),
      currency: organization.currency,
      isActive: checkbox(formData, "isActive"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Product or service updated");
}

export async function createCompanyAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/companies");
  try {
    createCompanyRecord(
      organization.id,
      {
        name: text(formData, "name"),
        website: optional(formData, "website"),
        industry: optional(formData, "industry"),
        phone: optional(formData, "phone"),
        email: optional(formData, "email"),
        address: optional(formData, "address"),
        notes: optional(formData, "notes"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Company added");
}

export async function updateCompanyAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const companyId = text(formData, "companyId");
  const back = returnTo(formData, `/crm/companies/${companyId}`);
  try {
    updateCompanyRecord(
      organization.id,
      companyId,
      {
        name: text(formData, "name"),
        website: optional(formData, "website"),
        industry: optional(formData, "industry"),
        phone: optional(formData, "phone"),
        email: optional(formData, "email"),
        address: optional(formData, "address"),
        notes: optional(formData, "notes"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Company updated");
}

export async function createBranchAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/settings/business");
  try {
    const name = text(formData, "name");
    if (!name) throw new Error("Branch name is required");
    createBranch(organization.id, {
      name,
      address: optional(formData, "address"),
      phone: optional(formData, "phone"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Branch added");
}

export async function setBranchActiveAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/settings/business");
  try {
    setBranchActive(
      organization.id,
      text(formData, "branchId"),
      checkbox(formData, "isActive"),
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Branch updated");
}

export async function updateBusinessSettingsAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/settings/business");
  try {
    const name = text(formData, "name");
    const currency = text(formData, "currency").toUpperCase();
    const timezone = text(formData, "timezone");
    if (!name) throw new Error("Business name is required");
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Currency must be a 3-letter ISO code");
    if (!timezone) throw new Error("Time zone is required");
    updateOrganizationSettings(organization.id, user.id, {
      name,
      currency,
      timezone,
      industry: optional(formData, "industry"),
      country: optional(formData, "country"),
      legalName: optional(formData, "legalName"),
      email: optional(formData, "email"),
      phone: optional(formData, "phone"),
      address: optional(formData, "address"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Business settings saved");
}

export async function createTaxRateAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/settings");
  try {
    const name = text(formData, "name");
    if (!name) throw new Error("Tax name is required");
    const percent = Number(text(formData, "ratePercent"));
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error("Enter a rate between 0 and 100");
    }
    createTaxRate(organization.id, {
      name,
      rateBps: Math.round(percent * 100),
      isDefault: checkbox(formData, "isDefault"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Tax rate added");
}

export async function updateInvoiceSettingsAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/settings");
  try {
    upsertInvoiceSettings(organization.id, {
      defaultTerms: optional(formData, "defaultTerms"),
      paymentInstructions: optional(formData, "paymentInstructions"),
      defaultDueDays: integer(formData, "defaultDueDays", 14),
      defaultQuotationValidityDays: integer(formData, "defaultQuotationValidityDays", 30),
      defaultTaxRateId: optional(formData, "defaultTaxRateId"),
    });
    for (const key of ["invoice", "quotation"] as const) {
      const prefix = text(formData, `${key}Prefix`);
      const padding = integer(formData, `${key}Padding`, 4);
      const nextNumber = integer(formData, `${key}NextNumber`, 1);
      if (!prefix) throw new Error("Numbering prefix is required");
      if (padding < 1 || padding > 10) throw new Error("Padding must be between 1 and 10");
      if (nextNumber < 1) throw new Error("Next number must be at least 1");
      upsertSequence(organization.id, key, { prefix, nextNumber, padding });
    }
  } catch (error) {
    fail(back, error);
  }
  done(back, "Invoicer settings saved");
}
