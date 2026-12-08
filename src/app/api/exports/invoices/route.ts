import { getCurrentSession } from "@/server/session";
import { listInvoices } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { minorToMajorString } from "@/lib/money";
import { todayDateString } from "@/lib/date";
import { csvResponse, toCsv } from "@/server/services/csv";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Sign in required", { status: 401 });
  const { organization } = session;

  const url = new URL(request.url);
  const from = url.searchParams.get("from") || undefined;
  const to = url.searchParams.get("to") || undefined;
  const today = todayDateString(organization.timezone);

  const invoices = listInvoices(organization.id, { from, to });
  const rows: (string | number | null)[][] = [
    [
      "invoice_number",
      "customer",
      "status",
      "issue_date",
      "due_date",
      "currency",
      "subtotal",
      "discount",
      "tax",
      "total",
      "paid",
      "balance",
    ],
    ...invoices.map((invoice) => [
      invoice.invoice_number,
      getCustomer(organization.id, invoice.customer_id)?.name ?? "",
      effectiveInvoiceStatus(invoice, today),
      invoice.issue_date,
      invoice.due_date,
      invoice.currency,
      minorToMajorString(invoice.subtotal_minor, invoice.currency),
      minorToMajorString(invoice.line_discount_minor + invoice.discount_minor, invoice.currency),
      minorToMajorString(invoice.tax_minor, invoice.currency),
      minorToMajorString(invoice.total_minor, invoice.currency),
      minorToMajorString(invoice.paid_minor, invoice.currency),
      minorToMajorString(invoice.balance_minor, invoice.currency),
    ]),
  ];

  return csvResponse(toCsv(rows), `invoices-${today}.csv`);
}
