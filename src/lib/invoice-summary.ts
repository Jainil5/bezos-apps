import { effectiveInvoiceStatus } from "@/domain/document-math";
import type { InvoiceRow } from "@/server/repositories/invoicer";

export interface InvoiceSummary {
  invoicedMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
  draftCount: number;
  overdueCount: number;
}

const FINANCIALLY_ACTIVE = ["issued", "partially_paid", "paid", "overdue"];

/**
 * Totals for a list of invoices. Drafts, cancelled and void invoices never
 * contribute to invoiced or outstanding amounts.
 */
export function summarizeInvoices(invoices: InvoiceRow[], today: string): InvoiceSummary {
  const summary: InvoiceSummary = {
    invoicedMinor: 0,
    paidMinor: 0,
    outstandingMinor: 0,
    overdueMinor: 0,
    draftCount: 0,
    overdueCount: 0,
  };

  for (const invoice of invoices) {
    if (invoice.status === "draft") summary.draftCount += 1;
    if (!FINANCIALLY_ACTIVE.includes(invoice.status)) continue;
    summary.invoicedMinor += invoice.total_minor;
    summary.paidMinor += invoice.paid_minor;
    const balance = Math.max(0, invoice.balance_minor);
    summary.outstandingMinor += balance;
    if (effectiveInvoiceStatus(invoice, today) === "overdue") {
      summary.overdueMinor += balance;
      summary.overdueCount += 1;
    }
  }

  return summary;
}
