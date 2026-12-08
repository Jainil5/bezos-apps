import { getDb, transaction, type Db } from "@/server/db/connection";
import { addDays, nowIso, todayDateString } from "@/lib/date";
import {
  computeDocumentTotals,
  canTransitionInvoiceStatus,
  effectiveInvoiceStatus,
  type DiscountType,
  type DocumentLineInput,
  type InvoiceStatus,
} from "@/domain/document-math";
import {
  getCustomer,
  getOrganization,
  recordActivity,
  recordAuditEvent,
} from "@/server/repositories/shared";
import {
  getInvoice,
  getInvoiceSettings,
  getPayment,
  getQuotation,
  getSequence,
  getTaxRate,
  insertInvoice,
  insertPayment,
  insertQuotation,
  listInvoiceItems,
  listQuotationItems,
  recordInvoiceStatusChange,
  replaceInvoiceItems,
  replaceQuotationItems,
  sumRecordedPayments,
  updateInvoice,
  updateQuotation,
  upsertSequence,
  voidPayment,
  type InvoiceItemRow,
  type InvoiceRow,
  type QuotationRow,
} from "@/server/repositories/invoicer";

export interface DocumentLineRequest extends DocumentLineInput {
  taxRateId?: string | null;
}

export interface DocumentRequest {
  customerId: string;
  issueDate: string;
  dueDate?: string | null;
  expiryDate?: string | null;
  currency?: string;
  notes?: string | null;
  terms?: string | null;
  paymentInstructions?: string | null;
  discountType?: DiscountType;
  discountValue?: number;
  lines: DocumentLineRequest[];
  sourceDealId?: string | null;
}

interface ResolvedLine extends DocumentLineInput {
  taxRateId: string | null;
  taxName: string | null;
  taxRateBps: number;
}

function resolveLines(
  organizationId: string,
  lines: DocumentLineRequest[],
  db: Db,
): ResolvedLine[] {
  if (lines.length === 0) throw new Error("Add at least one line item");
  return lines.map((line) => {
    if (!line.description?.trim()) throw new Error("Every line needs a description");
    let taxName = line.taxName ?? null;
    let taxRateBps = line.taxRateBps ?? 0;
    const taxRateId = line.taxRateId ?? null;
    if (taxRateId) {
      const rate = getTaxRate(organizationId, taxRateId, db);
      if (!rate) throw new Error("Selected tax rate does not exist");
      // Snapshot the tax name and rate so issued documents never change later.
      taxName = rate.name;
      taxRateBps = rate.rate_bps;
    }
    return {
      productServiceId: line.productServiceId ?? null,
      description: line.description.trim(),
      quantityMilli: line.quantityMilli,
      unitPriceMinor: line.unitPriceMinor,
      discountType: line.discountType ?? "amount",
      discountValue: line.discountValue ?? 0,
      taxRateId,
      taxName,
      taxRateBps,
    };
  });
}

/** Formats and consumes the next number for a document type. */
export function nextDocumentNumber(
  organizationId: string,
  sequenceKey: "invoice" | "quotation",
  db: Db = getDb(),
): string {
  const sequence = getSequence(organizationId, sequenceKey, db);
  const prefix = sequence?.prefix ?? (sequenceKey === "invoice" ? "INV-" : "QUO-");
  const padding = sequence?.padding ?? 4;
  const nextNumber = sequence?.next_number ?? 1;
  upsertSequence(
    organizationId,
    sequenceKey,
    { prefix, nextNumber: nextNumber + 1, padding },
    db,
  );
  return `${prefix}${String(nextNumber).padStart(padding, "0")}`;
}

function defaultDueDate(organizationId: string, issueDate: string, db: Db): string {
  const settings = getInvoiceSettings(organizationId, db);
  return addDays(issueDate, settings?.default_due_days ?? 14);
}

/* ------------------------------- quotations ------------------------------ */

export function createQuotation(
  organizationId: string,
  input: DocumentRequest,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): QuotationRow {
  const customer = getCustomer(organizationId, input.customerId, db);
  if (!customer) throw new Error("Select a customer");
  const organization = getOrganization(organizationId, db);
  const currency = input.currency ?? organization?.currency ?? "USD";

  return transaction(() => {
    const lines = resolveLines(organizationId, input.lines, db);
    const totals = computeDocumentTotals(lines, {
      type: input.discountType ?? "amount",
      value: input.discountValue ?? 0,
    });
    const settings = getInvoiceSettings(organizationId, db);
    const quotation = insertQuotation(
      {
        organization_id: organizationId,
        customer_id: customer.id,
        quotation_number: nextDocumentNumber(organizationId, "quotation", db),
        status: "draft",
        issue_date: input.issueDate,
        expiry_date:
          input.expiryDate ??
          addDays(input.issueDate, settings?.default_quotation_validity_days ?? 14),
        currency,
        notes: input.notes ?? null,
        terms: input.terms ?? settings?.default_terms ?? null,
        subtotal_minor: totals.subtotalMinor,
        line_discount_minor: totals.lineDiscountMinor,
        discount_type: input.discountType ?? "amount",
        discount_value: input.discountValue ?? 0,
        discount_minor: totals.discountMinor,
        tax_minor: totals.taxMinor,
        total_minor: totals.totalMinor,
        source_deal_id: input.sourceDealId ?? null,
        converted_invoice_id: null,
        created_by: options.userId ?? null,
      },
      db,
    );
    replaceQuotationItems(
      quotation.id,
      totals.lines.map((line, index) => ({
        product_service_id: line.productServiceId ?? null,
        description: line.description,
        quantity_milli: line.quantityMilli,
        unit_price_minor: line.unitPriceMinor,
        discount_type: line.discountType ?? "amount",
        discount_value: line.discountValue ?? 0,
        discount_minor: line.discountMinor,
        tax_rate_id: line.taxRateId ?? null,
        tax_name: line.taxName ?? null,
        tax_rate_bps: line.taxRateBps ?? 0,
        tax_minor: line.taxMinor,
        line_total_minor: line.lineTotalMinor,
        sort_order: index,
      })),
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: customer.id,
        activityType: "quotation_created",
        sourceApp: "invoicer",
        title: `Quotation ${quotation.quotation_number} created`,
        entityType: "quotation",
        entityId: quotation.id,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "quotation.create",
        entityType: "quotation",
        entityId: quotation.id,
      },
      db,
    );
    return quotation;
  }, db);
}

/** Replaces the lines of a draft quotation. Sent or converted quotations are immutable. */
export function updateDraftQuotation(
  organizationId: string,
  quotationId: string,
  input: DocumentRequest,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): QuotationRow {
  const quotation = getQuotation(organizationId, quotationId, db);
  if (!quotation) throw new Error("Quotation not found");
  if (quotation.status !== "draft") {
    throw new Error("Only draft quotations can be edited");
  }
  const customer = getCustomer(organizationId, input.customerId, db);
  if (!customer) throw new Error("Select a customer");

  return transaction(() => {
    const lines = resolveLines(organizationId, input.lines, db);
    const totals = computeDocumentTotals(lines, {
      type: input.discountType ?? "amount",
      value: input.discountValue ?? 0,
    });
    replaceQuotationItems(
      quotationId,
      totals.lines.map((line, index) => ({
        product_service_id: line.productServiceId ?? null,
        description: line.description,
        quantity_milli: line.quantityMilli,
        unit_price_minor: line.unitPriceMinor,
        discount_type: line.discountType ?? "amount",
        discount_value: line.discountValue ?? 0,
        discount_minor: line.discountMinor,
        tax_rate_id: line.taxRateId ?? null,
        tax_name: line.taxName ?? null,
        tax_rate_bps: line.taxRateBps ?? 0,
        tax_minor: line.taxMinor,
        line_total_minor: line.lineTotalMinor,
        sort_order: index,
      })),
      db,
    );
    updateQuotation(
      organizationId,
      quotationId,
      {
        customer_id: customer.id,
        issue_date: input.issueDate,
        expiry_date: input.expiryDate ?? quotation.expiry_date,
        currency: input.currency ?? quotation.currency,
        notes: input.notes ?? quotation.notes,
        terms: input.terms ?? quotation.terms,
        subtotal_minor: totals.subtotalMinor,
        line_discount_minor: totals.lineDiscountMinor,
        discount_type: input.discountType ?? "amount",
        discount_value: input.discountValue ?? 0,
        discount_minor: totals.discountMinor,
        tax_minor: totals.taxMinor,
        total_minor: totals.totalMinor,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "quotation.update",
        entityType: "quotation",
        entityId: quotationId,
      },
      db,
    );
    return getQuotation(organizationId, quotationId, db) as QuotationRow;
  }, db);
}

export function duplicateQuotation(
  organizationId: string,
  quotationId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): QuotationRow {
  const quotation = getQuotation(organizationId, quotationId, db);
  if (!quotation) throw new Error("Quotation not found");
  const items = listQuotationItems(quotationId, db);
  return createQuotation(
    organizationId,
    {
      customerId: quotation.customer_id,
      issueDate: todayDateString(),
      expiryDate: null,
      currency: quotation.currency,
      notes: quotation.notes,
      terms: quotation.terms,
      discountType: quotation.discount_type,
      discountValue: quotation.discount_value,
      lines: items.map((item) => ({
        productServiceId: item.product_service_id,
        description: item.description,
        quantityMilli: item.quantity_milli,
        unitPriceMinor: item.unit_price_minor,
        discountType: item.discount_type,
        discountValue: item.discount_value,
        taxRateId: item.tax_rate_id,
      })),
    },
    options,
    db,
  );
}

export const QUOTATION_STATUSES = [
  "draft",
  "sent",
  "accepted",
  "rejected",
  "expired",
  "converted",
] as const;

export function setQuotationStatus(
  organizationId: string,
  quotationId: string,
  status: (typeof QUOTATION_STATUSES)[number],
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const quotation = getQuotation(organizationId, quotationId, db);
  if (!quotation) throw new Error("Quotation not found");
  if (quotation.status === "converted") {
    throw new Error("A converted quotation cannot change status");
  }
  transaction(() => {
    updateQuotation(organizationId, quotationId, { status }, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "quotation.status",
        entityType: "quotation",
        entityId: quotationId,
        metadata: { from: quotation.status, to: status },
      },
      db,
    );
  }, db);
}

export function deleteDraftQuotation(
  organizationId: string,
  quotationId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const quotation = getQuotation(organizationId, quotationId, db);
  if (!quotation) throw new Error("Quotation not found");
  if (quotation.status !== "draft") throw new Error("Only draft quotations can be deleted");
  transaction(() => {
    db.prepare("DELETE FROM quotations WHERE organization_id = ? AND id = ?").run(
      organizationId,
      quotationId,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "quotation.delete",
        entityType: "quotation",
        entityId: quotationId,
      },
      db,
    );
  }, db);
}

/* -------------------------------- invoices ------------------------------- */

export function createInvoice(
  organizationId: string,
  input: DocumentRequest,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  const customer = getCustomer(organizationId, input.customerId, db);
  if (!customer) throw new Error("Select a customer");
  const organization = getOrganization(organizationId, db);
  const currency = input.currency ?? organization?.currency ?? "USD";

  return transaction(() => {
    const lines = resolveLines(organizationId, input.lines, db);
    const totals = computeDocumentTotals(lines, {
      type: input.discountType ?? "amount",
      value: input.discountValue ?? 0,
    });
    const settings = getInvoiceSettings(organizationId, db);
    const invoice = insertInvoice(
      {
        organization_id: organizationId,
        customer_id: customer.id,
        invoice_number: nextDocumentNumber(organizationId, "invoice", db),
        status: "draft",
        issue_date: input.issueDate,
        due_date: input.dueDate ?? defaultDueDate(organizationId, input.issueDate, db),
        currency,
        notes: input.notes ?? null,
        payment_instructions:
          input.paymentInstructions ?? settings?.payment_instructions ?? null,
        terms: input.terms ?? settings?.default_terms ?? null,
        subtotal_minor: totals.subtotalMinor,
        line_discount_minor: totals.lineDiscountMinor,
        discount_type: input.discountType ?? "amount",
        discount_value: input.discountValue ?? 0,
        discount_minor: totals.discountMinor,
        tax_minor: totals.taxMinor,
        total_minor: totals.totalMinor,
        paid_minor: 0,
        balance_minor: totals.totalMinor,
        source_quotation_id: null,
        source_deal_id: input.sourceDealId ?? null,
        issued_at: null,
        created_by: options.userId ?? null,
      },
      db,
    );
    replaceInvoiceItems(
      invoice.id,
      totals.lines.map((line, index) => ({
        product_service_id: line.productServiceId ?? null,
        description: line.description,
        quantity_milli: line.quantityMilli,
        unit_price_minor: line.unitPriceMinor,
        discount_type: line.discountType ?? "amount",
        discount_value: line.discountValue ?? 0,
        discount_minor: line.discountMinor,
        tax_rate_id: line.taxRateId ?? null,
        tax_name: line.taxName ?? null,
        tax_rate_bps: line.taxRateBps ?? 0,
        tax_minor: line.taxMinor,
        line_total_minor: line.lineTotalMinor,
        sort_order: index,
      })),
      db,
    );
    recordInvoiceStatusChange(
      {
        organizationId,
        invoiceId: invoice.id,
        fromStatus: null,
        toStatus: "draft",
        changedBy: options.userId ?? null,
      },
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: customer.id,
        activityType: "invoice_created",
        sourceApp: "invoicer",
        title: `Invoice ${invoice.invoice_number} created`,
        entityType: "invoice",
        entityId: invoice.id,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "invoice.create",
        entityType: "invoice",
        entityId: invoice.id,
      },
      db,
    );
    return invoice;
  }, db);
}

/**
 * Replaces the lines of a draft invoice. Issued invoices are never rewritten;
 * they can only change through status changes and payments.
 */
export function updateDraftInvoice(
  organizationId: string,
  invoiceId: string,
  input: DocumentRequest,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  const invoice = getInvoice(organizationId, invoiceId, db);
  if (!invoice) throw new Error("Invoice not found");
  if (invoice.status !== "draft") {
    throw new Error("Only draft invoices can be edited. Issue a credit note or void instead.");
  }
  const customer = getCustomer(organizationId, input.customerId, db);
  if (!customer) throw new Error("Select a customer");

  return transaction(() => {
    const lines = resolveLines(organizationId, input.lines, db);
    const totals = computeDocumentTotals(lines, {
      type: input.discountType ?? "amount",
      value: input.discountValue ?? 0,
    });
    replaceInvoiceItems(
      invoiceId,
      totals.lines.map((line, index) => ({
        product_service_id: line.productServiceId ?? null,
        description: line.description,
        quantity_milli: line.quantityMilli,
        unit_price_minor: line.unitPriceMinor,
        discount_type: line.discountType ?? "amount",
        discount_value: line.discountValue ?? 0,
        discount_minor: line.discountMinor,
        tax_rate_id: line.taxRateId ?? null,
        tax_name: line.taxName ?? null,
        tax_rate_bps: line.taxRateBps ?? 0,
        tax_minor: line.taxMinor,
        line_total_minor: line.lineTotalMinor,
        sort_order: index,
      })),
      db,
    );
    updateInvoice(
      organizationId,
      invoiceId,
      {
        customer_id: customer.id,
        issue_date: input.issueDate,
        due_date: input.dueDate ?? invoice.due_date,
        currency: input.currency ?? invoice.currency,
        notes: input.notes ?? invoice.notes,
        terms: input.terms ?? invoice.terms,
        payment_instructions: input.paymentInstructions ?? invoice.payment_instructions,
        subtotal_minor: totals.subtotalMinor,
        line_discount_minor: totals.lineDiscountMinor,
        discount_type: input.discountType ?? "amount",
        discount_value: input.discountValue ?? 0,
        discount_minor: totals.discountMinor,
        tax_minor: totals.taxMinor,
        total_minor: totals.totalMinor,
        balance_minor: totals.totalMinor,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "invoice.update",
        entityType: "invoice",
        entityId: invoiceId,
      },
      db,
    );
    return getInvoice(organizationId, invoiceId, db) as InvoiceRow;
  }, db);
}

export function changeInvoiceStatus(
  organizationId: string,
  invoiceId: string,
  toStatus: InvoiceStatus,
  options: { userId?: string | null; note?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  const invoice = getInvoice(organizationId, invoiceId, db);
  if (!invoice) throw new Error("Invoice not found");
  const fromStatus = invoice.status as InvoiceStatus;
  if (!canTransitionInvoiceStatus(fromStatus, toStatus)) {
    throw new Error(`Cannot change an invoice from ${fromStatus} to ${toStatus}`);
  }
  return transaction(() => {
    updateInvoice(
      organizationId,
      invoiceId,
      {
        status: toStatus,
        issued_at: toStatus === "issued" ? nowIso() : invoice.issued_at,
      },
      db,
    );
    recordInvoiceStatusChange(
      {
        organizationId,
        invoiceId,
        fromStatus,
        toStatus,
        note: options.note ?? null,
        changedBy: options.userId ?? null,
      },
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: invoice.customer_id,
        activityType: `invoice_${toStatus}`,
        sourceApp: "invoicer",
        title: `Invoice ${invoice.invoice_number} marked ${toStatus.replace("_", " ")}`,
        entityType: "invoice",
        entityId: invoiceId,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "invoice.status",
        entityType: "invoice",
        entityId: invoiceId,
        metadata: { from: fromStatus, to: toStatus },
      },
      db,
    );
    return getInvoice(organizationId, invoiceId, db) as InvoiceRow;
  }, db);
}

export function issueInvoice(
  organizationId: string,
  invoiceId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  return changeInvoiceStatus(organizationId, invoiceId, "issued", options, db);
}

export function duplicateInvoice(
  organizationId: string,
  invoiceId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  const invoice = getInvoice(organizationId, invoiceId, db);
  if (!invoice) throw new Error("Invoice not found");
  const items = listInvoiceItems(invoiceId, db);
  return createInvoice(
    organizationId,
    {
      customerId: invoice.customer_id,
      issueDate: todayDateString(),
      dueDate: null,
      currency: invoice.currency,
      notes: invoice.notes,
      terms: invoice.terms,
      paymentInstructions: invoice.payment_instructions,
      discountType: invoice.discount_type,
      discountValue: invoice.discount_value,
      lines: items.map((item) => ({
        productServiceId: item.product_service_id,
        description: item.description,
        quantityMilli: item.quantity_milli,
        unitPriceMinor: item.unit_price_minor,
        discountType: item.discount_type,
        discountValue: item.discount_value,
        taxRateId: item.tax_rate_id,
      })),
    },
    options,
    db,
  );
}

/**
 * Converts a quotation into a draft invoice, keeping the customer and the
 * line-item snapshots. The quotation is marked "converted" and linked back.
 */
export function convertQuotationToInvoice(
  organizationId: string,
  quotationId: string,
  options: { userId?: string | null; issueDate?: string; dueDate?: string | null } = {},
  db: Db = getDb(),
): InvoiceRow {
  const quotation = getQuotation(organizationId, quotationId, db);
  if (!quotation) throw new Error("Quotation not found");
  if (quotation.converted_invoice_id) {
    throw new Error("This quotation has already been converted");
  }
  if (quotation.status === "rejected") {
    throw new Error("A rejected quotation cannot be converted");
  }
  const items = listQuotationItems(quotationId, db);
  const issueDate = options.issueDate ?? todayDateString();

  return transaction(() => {
    const invoice = createInvoice(
      organizationId,
      {
        customerId: quotation.customer_id,
        issueDate,
        dueDate: options.dueDate ?? null,
        currency: quotation.currency,
        notes: quotation.notes,
        terms: quotation.terms,
        discountType: quotation.discount_type,
        discountValue: quotation.discount_value,
        sourceDealId: quotation.source_deal_id,
        lines: items.map((item) => ({
          productServiceId: item.product_service_id,
          description: item.description,
          quantityMilli: item.quantity_milli,
          unitPriceMinor: item.unit_price_minor,
          discountType: item.discount_type,
          discountValue: item.discount_value,
          taxRateId: item.tax_rate_id,
        })),
      },
      options,
      db,
    );
    updateInvoice(organizationId, invoice.id, { source_quotation_id: quotation.id }, db);
    updateQuotation(
      organizationId,
      quotationId,
      { status: "converted", converted_invoice_id: invoice.id },
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: quotation.customer_id,
        activityType: "quotation_converted",
        sourceApp: "invoicer",
        title: `Quotation ${quotation.quotation_number} converted to invoice ${invoice.invoice_number}`,
        entityType: "invoice",
        entityId: invoice.id,
        createdBy: options.userId ?? null,
      },
      db,
    );
    return { ...invoice, source_quotation_id: quotation.id };
  }, db);
}

/* -------------------------------- payments ------------------------------- */

export const PAYMENT_METHODS = ["cash", "bank_transfer", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

function refreshInvoicePaymentState(
  organizationId: string,
  invoice: InvoiceRow,
  options: { userId?: string | null; today: string },
  db: Db,
): InvoiceRow {
  const paid = sumRecordedPayments(invoice.id, db);
  const balance = invoice.total_minor - paid;
  let status = invoice.status as InvoiceStatus;
  if (status !== "draft" && status !== "cancelled" && status !== "void") {
    if (balance <= 0 && invoice.total_minor > 0) status = "paid";
    else if (paid > 0) status = "partially_paid";
    else status = invoice.status === "overdue" ? "overdue" : "issued";
  }
  updateInvoice(
    organizationId,
    invoice.id,
    { paid_minor: paid, balance_minor: balance, status },
    db,
  );
  if (status !== invoice.status) {
    recordInvoiceStatusChange(
      {
        organizationId,
        invoiceId: invoice.id,
        fromStatus: invoice.status,
        toStatus: status,
        changedBy: options.userId ?? null,
        note: "Updated from recorded payments",
      },
      db,
    );
  }
  return getInvoice(organizationId, invoice.id, db) as InvoiceRow;
}

export function recordInvoicePayment(
  organizationId: string,
  invoiceId: string,
  input: {
    paymentDate: string;
    amountMinor: number;
    method: PaymentMethod;
    reference?: string | null;
    notes?: string | null;
  },
  options: { userId?: string | null; today?: string } = {},
  db: Db = getDb(),
): InvoiceRow {
  const invoice = getInvoice(organizationId, invoiceId, db);
  if (!invoice) throw new Error("Invoice not found");
  if (invoice.status === "draft") {
    throw new Error("Issue the invoice before recording a payment");
  }
  if (invoice.status === "cancelled" || invoice.status === "void") {
    throw new Error("Payments cannot be recorded against a cancelled or void invoice");
  }
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error("Payment amount must be greater than zero");
  }
  if (input.amountMinor > invoice.balance_minor) {
    throw new Error("Payment cannot exceed the outstanding balance");
  }

  return transaction(() => {
    insertPayment(
      {
        organization_id: organizationId,
        invoice_id: invoiceId,
        payment_date: input.paymentDate,
        amount_minor: input.amountMinor,
        currency: invoice.currency,
        method: input.method,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        created_by: options.userId ?? null,
      },
      db,
    );
    const updated = refreshInvoicePaymentState(
      organizationId,
      invoice,
      { userId: options.userId ?? null, today: options.today ?? todayDateString() },
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: invoice.customer_id,
        activityType: "payment_recorded",
        sourceApp: "invoicer",
        title: `Payment recorded on invoice ${invoice.invoice_number}`,
        entityType: "invoice",
        entityId: invoiceId,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "payment.record",
        entityType: "invoice",
        entityId: invoiceId,
        metadata: { amountMinor: input.amountMinor, method: input.method },
      },
      db,
    );
    return updated;
  }, db);
}

/** Voids a payment instead of deleting it, so settled history stays visible. */
export function voidInvoicePayment(
  organizationId: string,
  paymentId: string,
  reason: string,
  options: { userId?: string | null; today?: string } = {},
  db: Db = getDb(),
): InvoiceRow {
  const payment = getPayment(organizationId, paymentId, db);
  if (!payment) throw new Error("Payment not found");
  if (payment.status === "void") throw new Error("Payment is already void");
  if (!reason.trim()) throw new Error("Give a reason for voiding this payment");
  const invoice = getInvoice(organizationId, payment.invoice_id, db);
  if (!invoice) throw new Error("Invoice not found");

  return transaction(() => {
    voidPayment(organizationId, paymentId, reason.trim(), db);
    const updated = refreshInvoicePaymentState(
      organizationId,
      invoice,
      { userId: options.userId ?? null, today: options.today ?? todayDateString() },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "payment.void",
        entityType: "payment",
        entityId: paymentId,
        metadata: { reason: reason.trim(), invoiceId: invoice.id },
      },
      db,
    );
    return updated;
  }, db);
}

export function customerOutstandingMinor(
  organizationId: string,
  customerId: string,
  db: Db = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(balance_minor), 0) AS total FROM invoices
       WHERE organization_id = ? AND customer_id = ?
         AND status IN ('issued','partially_paid','overdue')`,
    )
    .get(organizationId, customerId) as { total: number };
  return row.total;
}

export function invoiceStatusForDisplay(
  invoice: Pick<InvoiceRow, "status" | "due_date" | "total_minor" | "paid_minor">,
  today: string,
): InvoiceStatus {
  return effectiveInvoiceStatus(invoice, today);
}

export type { InvoiceItemRow };
