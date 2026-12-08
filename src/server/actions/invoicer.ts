"use server";

import { z } from "zod";
import { requireOrganization } from "@/server/session";
import {
  changeInvoiceStatus,
  convertQuotationToInvoice,
  createInvoice,
  createQuotation,
  deleteDraftQuotation,
  duplicateInvoice,
  duplicateQuotation,
  issueInvoice,
  recordInvoicePayment,
  setQuotationStatus,
  updateDraftInvoice,
  updateDraftQuotation,
  voidInvoicePayment,
  PAYMENT_METHODS,
  QUOTATION_STATUSES,
  type DocumentLineRequest,
  type DocumentRequest,
  type PaymentMethod,
} from "@/server/services/invoicer";
import { getInvoice, getQuotation } from "@/server/repositories/invoicer";
import { parseMoneyToMinor } from "@/lib/money";
import { parseQuantityToMilli } from "@/lib/quantity";
import { todayDateString } from "@/lib/date";
import type { DiscountType, InvoiceStatus } from "@/domain/document-math";
import { done, fail, optional, returnTo, text } from "./common";

const dateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");

function rawList(form: FormData, key: string): string[] {
  return form.getAll(key).map((value) => String(value).trim());
}

function discountValue(raw: string, type: DiscountType, currency: string): number {
  if (raw === "") return 0;
  if (type === "percent") {
    const percent = Number(raw);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error("A percentage discount must be between 0 and 100");
    }
    return Math.round(percent * 100);
  }
  return parseMoneyToMinor(raw, currency);
}

function readLines(form: FormData, currency: string): DocumentLineRequest[] {
  const descriptions = rawList(form, "line_description");
  const quantities = rawList(form, "line_quantity");
  const prices = rawList(form, "line_unitPrice");
  const discountTypes = rawList(form, "line_discountType");
  const discountValues = rawList(form, "line_discountValue");
  const taxRateIds = rawList(form, "line_taxRateId");
  const productIds = rawList(form, "line_productId");

  const lines: DocumentLineRequest[] = [];
  descriptions.forEach((description, index) => {
    if (description === "") return;
    const type: DiscountType = discountTypes[index] === "percent" ? "percent" : "amount";
    lines.push({
      productServiceId: productIds[index] || null,
      description,
      quantityMilli: parseQuantityToMilli(quantities[index] || "1"),
      unitPriceMinor: parseMoneyToMinor(prices[index] || "0", currency),
      discountType: type,
      discountValue: discountValue(discountValues[index] ?? "", type, currency),
      taxRateId: taxRateIds[index] || null,
    });
  });
  return lines;
}

function readDocument(form: FormData, currency: string): DocumentRequest {
  const discountType: DiscountType = text(form, "discountType") === "percent" ? "percent" : "amount";
  const issueDate = dateString.parse(text(form, "issueDate"));
  const dueDate = text(form, "dueDate");
  const expiryDate = text(form, "expiryDate");
  return {
    customerId: text(form, "customerId"),
    issueDate,
    dueDate: dueDate ? dateString.parse(dueDate) : null,
    expiryDate: expiryDate ? dateString.parse(expiryDate) : null,
    currency,
    notes: optional(form, "notes"),
    terms: optional(form, "terms"),
    paymentInstructions: optional(form, "paymentInstructions"),
    discountType,
    discountValue: discountValue(text(form, "discountValue"), discountType, currency),
    lines: readLines(form, currency),
  };
}

export async function createInvoiceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/invoices");
  let target = back;
  try {
    const invoice = createInvoice(
      organization.id,
      readDocument(formData, organization.currency),
      { userId: user.id },
    );
    target = `/invoicer/invoices/${invoice.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Invoice created as a draft");
}

export async function updateInvoiceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const invoiceId = text(formData, "invoiceId");
  const back = returnTo(formData, `/invoicer/invoices/${invoiceId}`);
  try {
    updateDraftInvoice(
      organization.id,
      invoiceId,
      readDocument(formData, organization.currency),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Draft invoice updated");
}

export async function issueInvoiceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const invoiceId = text(formData, "invoiceId");
  const back = returnTo(formData, `/invoicer/invoices/${invoiceId}`);
  try {
    issueInvoice(organization.id, invoiceId, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Invoice issued");
}

export async function changeInvoiceStatusAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const invoiceId = text(formData, "invoiceId");
  const back = returnTo(formData, `/invoicer/invoices/${invoiceId}`);
  try {
    changeInvoiceStatus(
      organization.id,
      invoiceId,
      text(formData, "toStatus") as InvoiceStatus,
      { userId: user.id, note: optional(formData, "note") },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Invoice status updated");
}

export async function duplicateInvoiceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const invoiceId = text(formData, "invoiceId");
  const back = returnTo(formData, `/invoicer/invoices/${invoiceId}`);
  let target = back;
  try {
    const copy = duplicateInvoice(organization.id, invoiceId, { userId: user.id });
    target = `/invoicer/invoices/${copy.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Invoice duplicated as a new draft");
}

export async function recordPaymentAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const invoiceId = text(formData, "invoiceId");
  const back = returnTo(formData, `/invoicer/invoices/${invoiceId}`);
  try {
    const invoice = getInvoice(organization.id, invoiceId);
    if (!invoice) throw new Error("Invoice not found");
    const method = text(formData, "method") as PaymentMethod;
    if (!PAYMENT_METHODS.includes(method)) throw new Error("Choose a payment method");
    recordInvoicePayment(
      organization.id,
      invoiceId,
      {
        paymentDate: dateString.parse(text(formData, "paymentDate")),
        amountMinor: parseMoneyToMinor(text(formData, "amount"), invoice.currency),
        method,
        reference: optional(formData, "reference"),
        notes: optional(formData, "notes"),
      },
      { userId: user.id, today: todayDateString(organization.timezone) },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Payment recorded");
}

export async function voidPaymentAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/payments");
  try {
    const reason = text(formData, "reason");
    if (!reason) throw new Error("Give a reason for voiding this payment");
    voidInvoicePayment(organization.id, text(formData, "paymentId"), reason, {
      userId: user.id,
      today: todayDateString(organization.timezone),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Payment voided. The original record is kept for the audit trail.");
}

export async function createQuotationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/quotations");
  let target = back;
  try {
    const quotation = createQuotation(
      organization.id,
      readDocument(formData, organization.currency),
      { userId: user.id },
    );
    target = `/invoicer/quotations/${quotation.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Quotation created");
}

export async function setQuotationStatusAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const quotationId = text(formData, "quotationId");
  const back = returnTo(formData, `/invoicer/quotations/${quotationId}`);
  try {
    const status = text(formData, "status") as (typeof QUOTATION_STATUSES)[number];
    if (!QUOTATION_STATUSES.includes(status)) throw new Error("Unknown quotation status");
    setQuotationStatus(organization.id, quotationId, status, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Quotation updated");
}

export async function deleteQuotationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/invoicer/quotations");
  try {
    deleteDraftQuotation(organization.id, text(formData, "quotationId"), { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Draft quotation deleted");
}

export async function convertQuotationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const quotationId = text(formData, "quotationId");
  const back = returnTo(formData, `/invoicer/quotations/${quotationId}`);
  let target = back;
  try {
    if (!getQuotation(organization.id, quotationId)) throw new Error("Quotation not found");
    const invoice = convertQuotationToInvoice(organization.id, quotationId, {
      userId: user.id,
      issueDate: text(formData, "issueDate") || todayDateString(organization.timezone),
    });
    target = `/invoicer/invoices/${invoice.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Quotation converted to an invoice");
}

export async function updateQuotationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const quotationId = text(formData, "quotationId");
  const back = returnTo(formData, `/invoicer/quotations/${quotationId}`);
  try {
    updateDraftQuotation(
      organization.id,
      quotationId,
      readDocument(formData, organization.currency),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Draft quotation updated");
}

export async function duplicateQuotationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const quotationId = text(formData, "quotationId");
  const back = returnTo(formData, `/invoicer/quotations/${quotationId}`);
  let target = back;
  try {
    const copy = duplicateQuotation(organization.id, quotationId, { userId: user.id });
    target = `/invoicer/quotations/${copy.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Quotation duplicated as a new draft");
}
