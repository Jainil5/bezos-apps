import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listInvoices, listPayments } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { formatMoney } from "@/lib/money";
import { formatDate, todayDateString } from "@/lib/date";
import { summarizeInvoices } from "@/lib/invoice-summary";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvoicerOverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const today = todayDateString(organization.timezone);
  const from = query(params, "from") || `${today.slice(0, 7)}-01`;
  const to = query(params, "to") || today;

  const invoices = listInvoices(organization.id, { from, to });
  const allInvoices = listInvoices(organization.id);
  const payments = listPayments(organization.id, { from, to });
  const summary = summarizeInvoices(invoices, today);
  const drafts = allInvoices.filter((invoice) => invoice.status === "draft").length;

  return (
    <div className="stack">
      <PageHeader title="Invoicer" description="Quotations, invoices, payments and balances.">
        <Link className="btn btn-primary" href="/invoicer/invoices/new">
          Create invoice
        </Link>
        <Link className="btn btn-secondary" href="/invoicer/quotations/new">
          Create quotation
        </Link>
        <Link className="btn btn-secondary" href="/invoicer/payments">
          Add payment
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Period" description="Totals below are calculated from stored invoices and payments.">
        <form method="get" className="row">
          <label className="label" htmlFor="from">
            From
          </label>
          <input id="from" name="from" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={from} />
          <label className="label" htmlFor="to">
            To
          </label>
          <input id="to" name="to" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={to} />
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
        </form>
      </Card>

      <div className="grid grid-4">
        <Stat label="Invoiced" value={formatMoney(summary.invoicedMinor, organization.currency)} hint={`${from} to ${to}`} />
        <Stat label="Paid" value={formatMoney(summary.paidMinor, organization.currency)} />
        <Stat label="Outstanding" value={formatMoney(summary.outstandingMinor, organization.currency)} />
        <Stat label="Overdue" value={formatMoney(summary.overdueMinor, organization.currency)} hint={`${summary.overdueCount} invoice(s)`} />
        <Stat label="Draft invoices" value={drafts} hint="Not included in totals" />
      </div>

      <div className="grid grid-2">
        <Card title="Recent invoices" actions={<Link className="btn btn-ghost btn-sm" href="/invoicer/invoices">View all</Link>}>
          {invoices.length === 0 ? (
            <EmptyState
              title="No invoices in this period"
              description="Create an invoice to start tracking what customers owe."
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Customer</th>
                    <th>Due</th>
                    <th className="num">Total</th>
                    <th className="num">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.slice(0, 8).map((invoice) => (
                    <tr key={invoice.id}>
                      <td>
                        <Link href={`/invoicer/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                      </td>
                      <td>{getCustomer(organization.id, invoice.customer_id)?.name ?? "—"}</td>
                      <td>{formatDate(invoice.due_date, organization.timezone)}</td>
                      <td className="num">{formatMoney(invoice.total_minor, invoice.currency)}</td>
                      <td className="num">{formatMoney(invoice.balance_minor, invoice.currency)}</td>
                      <td>
                        <StatusBadge status={effectiveInvoiceStatus(invoice, today)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Recent payments" actions={<Link className="btn btn-ghost btn-sm" href="/invoicer/payments">View all</Link>}>
          {payments.length === 0 ? (
            <EmptyState title="No payments in this period" description="Record a payment from an issued invoice." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Invoice</th>
                    <th>Method</th>
                    <th className="num">Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.slice(0, 8).map((payment) => (
                    <tr key={payment.id}>
                      <td>{formatDate(payment.payment_date, organization.timezone)}</td>
                      <td>
                        <Link href={`/invoicer/invoices/${payment.invoice_id}`}>Open</Link>
                      </td>
                      <td>{payment.method.replace("_", " ")}</td>
                      <td className="num">{formatMoney(payment.amount_minor, payment.currency)}</td>
                      <td>
                        <StatusBadge status={payment.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
