import { getCurrentSession } from "@/server/session";
import { listInvoices } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import {
  revenueByCustomer,
  revenueByProduct,
  sumPayments,
  taxSummary,
} from "@/server/repositories/reports";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { minorToMajorString } from "@/lib/money";
import { formatQuantity } from "@/lib/quantity";
import { todayDateString } from "@/lib/date";
import { summarizeInvoices } from "@/lib/invoice-summary";
import { csvResponse, toCsv } from "@/server/services/csv";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Sign in required", { status: 401 });
  const { organization } = session;
  const currency = organization.currency;

  const url = new URL(request.url);
  const today = todayDateString(organization.timezone);
  const from = url.searchParams.get("from") || `${today.slice(0, 7)}-01`;
  const to = url.searchParams.get("to") || today;
  const section = url.searchParams.get("section") || "summary";

  let rows: (string | number | null)[][];
  switch (section) {
    case "customers":
      rows = [
        ["customer", "invoice_count", "invoiced", "paid", "outstanding", "currency"],
        ...revenueByCustomer(organization.id, from, to).map((row) => [
          row.customer_name,
          row.invoice_count,
          minorToMajorString(row.total_minor, currency),
          minorToMajorString(row.paid_minor, currency),
          minorToMajorString(row.balance_minor, currency),
          currency,
        ]),
      ];
      break;
    case "products":
      rows = [
        ["description", "quantity", "net_revenue", "currency"],
        ...revenueByProduct(organization.id, from, to).map((row) => [
          row.description,
          formatQuantity(row.quantity_milli),
          minorToMajorString(row.total_minor, currency),
          currency,
        ]),
      ];
      break;
    case "tax":
      rows = [
        ["tax_name", "rate_percent", "taxable", "tax", "currency"],
        ...taxSummary(organization.id, from, to).map((row) => [
          row.tax_name ?? "No tax",
          (row.tax_rate_bps / 100).toFixed(2),
          minorToMajorString(row.taxable_minor, currency),
          minorToMajorString(row.tax_minor, currency),
          currency,
        ]),
      ];
      break;
    case "overdue": {
      const overdue = listInvoices(organization.id, { from, to }).filter(
        (invoice) => effectiveInvoiceStatus(invoice, today) === "overdue",
      );
      rows = [
        ["invoice_number", "customer", "due_date", "total", "balance", "currency"],
        ...overdue.map((invoice) => [
          invoice.invoice_number,
          getCustomer(organization.id, invoice.customer_id)?.name ?? "",
          invoice.due_date,
          minorToMajorString(invoice.total_minor, invoice.currency),
          minorToMajorString(invoice.balance_minor, invoice.currency),
          invoice.currency,
        ]),
      ];
      break;
    }
    default: {
      const summary = summarizeInvoices(listInvoices(organization.id, { from, to }), today);
      rows = [
        ["metric", "amount", "currency", "from", "to"],
        ["invoiced", minorToMajorString(summary.invoicedMinor, currency), currency, from, to],
        ["paid", minorToMajorString(sumPayments(organization.id, from, to), currency), currency, from, to],
        ["outstanding", minorToMajorString(summary.outstandingMinor, currency), currency, from, to],
        ["overdue", minorToMajorString(summary.overdueMinor, currency), currency, from, to],
        ["overdue_invoice_count", summary.overdueCount, currency, from, to],
      ];
    }
  }

  return csvResponse(toCsv(rows), `invoicer-${section}-${from}-to-${to}.csv`);
}
