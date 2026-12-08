import { applyBps, multiplyByQuantity } from "@/lib/money";

export type DiscountType = "amount" | "percent";

export interface DocumentLineInput {
  productServiceId?: string | null;
  description: string;
  quantityMilli: number;
  unitPriceMinor: number;
  discountType?: DiscountType;
  discountValue?: number;
  taxRateId?: string | null;
  taxName?: string | null;
  taxRateBps?: number;
}

export interface ComputedLine extends Omit<DocumentLineInput, "discountType" | "discountValue" | "taxRateBps"> {
  discountType: DiscountType;
  discountValue: number;
  taxRateBps: number;
  baseMinor: number;
  discountMinor: number;
  taxableMinor: number;
  documentDiscountShareMinor: number;
  taxMinor: number;
  lineTotalMinor: number;
}

export interface DocumentTotals {
  lines: ComputedLine[];
  subtotalMinor: number;
  lineDiscountMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export interface DocumentDiscount {
  type: DiscountType;
  /** Minor units when type is "amount", basis points when type is "percent". */
  value: number;
}

/**
 * Single source of truth for quotation and invoice arithmetic.
 *
 * Line discounts reduce the line's taxable base. A document-level discount is
 * allocated across lines in proportion to their taxable base so tax is computed
 * on the amount the customer actually pays.
 */
export function computeDocumentTotals(
  inputs: DocumentLineInput[],
  documentDiscount: DocumentDiscount = { type: "amount", value: 0 },
): DocumentTotals {
  if (inputs.length === 0) {
    return {
      lines: [],
      subtotalMinor: 0,
      lineDiscountMinor: 0,
      discountMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
    };
  }

  const lines: ComputedLine[] = inputs.map((input) => {
    if (input.quantityMilli < 0 || input.unitPriceMinor < 0) {
      throw new Error("Quantity and unit price must not be negative");
    }
    const baseMinor = multiplyByQuantity(input.unitPriceMinor, input.quantityMilli);
    const discountType = input.discountType ?? "amount";
    const discountValue = input.discountValue ?? 0;
    if (discountValue < 0) throw new Error("Discount must not be negative");
    const discountMinor =
      discountType === "percent"
        ? Math.min(baseMinor, applyBps(baseMinor, discountValue))
        : Math.min(baseMinor, discountValue);
    const taxableMinor = baseMinor - discountMinor;
    return {
      ...input,
      discountType,
      discountValue,
      taxRateBps: input.taxRateBps ?? 0,
      baseMinor,
      discountMinor,
      taxableMinor,
      documentDiscountShareMinor: 0,
      taxMinor: 0,
      lineTotalMinor: 0,
    };
  });

  const subtotalMinor = lines.reduce((sum, line) => sum + line.baseMinor, 0);
  const lineDiscountMinor = lines.reduce((sum, line) => sum + line.discountMinor, 0);
  const taxableTotal = subtotalMinor - lineDiscountMinor;

  let discountMinor = 0;
  if (documentDiscount.value > 0) {
    discountMinor =
      documentDiscount.type === "percent"
        ? applyBps(taxableTotal, documentDiscount.value)
        : documentDiscount.value;
  }
  if (discountMinor > taxableTotal) {
    throw new Error("Document discount cannot exceed the amount before tax");
  }

  // Proportional allocation; the last line absorbs the rounding remainder.
  let allocated = 0;
  lines.forEach((line, index) => {
    if (index === lines.length - 1) {
      line.documentDiscountShareMinor = discountMinor - allocated;
    } else {
      const share =
        taxableTotal === 0
          ? 0
          : Math.floor((discountMinor * line.taxableMinor) / taxableTotal);
      line.documentDiscountShareMinor = share;
      allocated += share;
    }
  });

  let taxMinor = 0;
  for (const line of lines) {
    const taxableAfterDocumentDiscount =
      line.taxableMinor - line.documentDiscountShareMinor;
    line.taxMinor = applyBps(taxableAfterDocumentDiscount, line.taxRateBps);
    line.lineTotalMinor = taxableAfterDocumentDiscount + line.taxMinor;
    taxMinor += line.taxMinor;
  }

  return {
    lines,
    subtotalMinor,
    lineDiscountMinor,
    discountMinor,
    taxMinor,
    totalMinor: taxableTotal - discountMinor + taxMinor,
  };
}

export type InvoiceStatus =
  | "draft"
  | "issued"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled"
  | "void";

export const INVOICE_STATUS_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ["issued", "cancelled"],
  issued: ["partially_paid", "paid", "overdue", "cancelled", "void"],
  partially_paid: ["paid", "overdue", "void"],
  overdue: ["partially_paid", "paid", "void"],
  paid: ["void"],
  cancelled: [],
  void: [],
};

export function canTransitionInvoiceStatus(
  from: InvoiceStatus,
  to: InvoiceStatus,
): boolean {
  if (from === to) return false;
  return (INVOICE_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Status shown to the user. "overdue" is derived rather than stored so a stale
 * row can never claim an invoice is current when its due date has passed.
 */
export function effectiveInvoiceStatus(
  invoice: {
    status: string;
    due_date: string | null;
    total_minor: number;
    paid_minor: number;
  },
  today: string,
): InvoiceStatus {
  const status = invoice.status as InvoiceStatus;
  const balance = invoice.total_minor - invoice.paid_minor;
  if (status === "draft" || status === "cancelled" || status === "void") {
    return status;
  }
  if (balance <= 0 && invoice.total_minor > 0) return "paid";
  if (invoice.paid_minor > 0 && balance > 0) {
    return invoice.due_date && invoice.due_date.slice(0, 10) < today
      ? "overdue"
      : "partially_paid";
  }
  if (invoice.due_date && invoice.due_date.slice(0, 10) < today && balance > 0) {
    return "overdue";
  }
  return status === "overdue" ? "issued" : status;
}

export function isInvoiceOverdue(
  invoice: { status: string; due_date: string | null; total_minor: number; paid_minor: number },
  today: string,
): boolean {
  return effectiveInvoiceStatus(invoice, today) === "overdue";
}
