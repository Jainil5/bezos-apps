import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listInvoices } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import {
  revenueByCustomer,
  revenueByProduct,
  sumPayments,
  taxSummary,
} from "@/server/repositories/reports";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { formatMoney } from "@/lib/money";
import { formatDate, todayDateString } from "@/lib/date";
import { formatQuantity } from "@/lib/quantity";
import { summarizeInvoices } from "@/lib/invoice-summary";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { BarChart } from "@/components/bar-chart";
import { Card, EmptyState, Feedback, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

function rangeQuery(from: string, to: string): string {
  return `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
}

export default async function InvoicerReportsPage({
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
  const summary = summarizeInvoices(invoices, today);
  const paymentsMinor = sumPayments(organization.id, from, to);
  const byCustomer = revenueByCustomer(organization.id, from, to);
  const byProduct = revenueByProduct(organization.id, from, to);
  const taxes = taxSummary(organization.id, from, to);
  const overdue = invoices.filter(
    (invoice) => effectiveInvoiceStatus(invoice, today) === "overdue",
  );
  const taxTotalMinor = taxes.reduce((total, row) => total + row.tax_minor, 0);

  return (
    <div className="stack">
      <PageHeader
        title="Reports"
        description="Every figure below is calculated from stored invoices and payments."
      >
        <a className="btn btn-secondary" href={`/api/exports/reports?section=summary&${rangeQuery(from, to)}`}>
          Export summary CSV
        </a>
        <a className="btn btn-secondary" href="/api/exports/invoices">
          Export invoices CSV
        </a>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Period">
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
        <p className="subtle">
          Draft, cancelled and void invoices are excluded from revenue figures. Overdue is derived
          from the due date and today’s date in {organization.timezone}.
        </p>
      </Card>

      <div className="grid grid-4">
        <Stat label="Invoiced" value={formatMoney(summary.invoicedMinor, organization.currency)} hint={`${from} to ${to}`} />
        <Stat label="Paid" value={formatMoney(paymentsMinor, organization.currency)} hint="Payments in period" />
        <Stat label="Outstanding" value={formatMoney(summary.outstandingMinor, organization.currency)} />
        <Stat label="Overdue" value={formatMoney(summary.overdueMinor, organization.currency)} hint={`${overdue.length} invoice(s)`} />
      </div>

      <Card
        title="Overdue invoices"
        actions={
          <a className="btn btn-ghost btn-sm" href={`/api/exports/reports?section=overdue&${rangeQuery(from, to)}`}>
            Export CSV
          </a>
        }
      >
        {overdue.length === 0 ? (
          <EmptyState title="Nothing is overdue" description="Invoices past their due date appear here." />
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
                {overdue.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link href={`/invoicer/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                    </td>
                    <td>{getCustomer(organization.id, invoice.customer_id)?.name ?? "—"}</td>
                    <td>{formatDate(invoice.due_date, organization.timezone)}</td>
                    <td className="num">{formatMoney(invoice.total_minor, invoice.currency)}</td>
                    <td className="num">{formatMoney(invoice.balance_minor, invoice.currency)}</td>
                    <td>
                      <StatusBadge status="overdue" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Revenue by customer"
        actions={
          <a className="btn btn-ghost btn-sm" href={`/api/exports/reports?section=customers&${rangeQuery(from, to)}`}>
            Export CSV
          </a>
        }
      >
        {byCustomer.length === 0 ? (
          <EmptyState title="No revenue in this period" />
        ) : (
          <>
            <BarChart
              title="Invoiced per customer"
              rows={byCustomer.map((row) => ({
                label: row.customer_name,
                value: row.total_minor,
                valueLabel: formatMoney(row.total_minor, organization.currency),
                href: `/crm/contacts/${row.customer_id}`,
              }))}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th className="num">Invoices</th>
                    <th className="num">Invoiced</th>
                    <th className="num">Paid</th>
                    <th className="num">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {byCustomer.map((row) => (
                    <tr key={row.customer_id}>
                      <td>
                        <Link href={`/crm/contacts/${row.customer_id}`}>{row.customer_name}</Link>
                      </td>
                      <td className="num">{row.invoice_count}</td>
                      <td className="num">{formatMoney(row.total_minor, organization.currency)}</td>
                      <td className="num">{formatMoney(row.paid_minor, organization.currency)}</td>
                      <td className="num">{formatMoney(row.balance_minor, organization.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card
        title="Revenue by product or service"
        description="Net of tax, grouped by the line description stored on each invoice."
        actions={
          <a className="btn btn-ghost btn-sm" href={`/api/exports/reports?section=products&${rangeQuery(from, to)}`}>
            Export CSV
          </a>
        }
      >
        {byProduct.length === 0 ? (
          <EmptyState title="No line items in this period" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="num">Quantity</th>
                  <th className="num">Net revenue</th>
                </tr>
              </thead>
              <tbody>
                {byProduct.map((row, index) => (
                  <tr key={`${row.product_service_id ?? "manual"}-${index}`}>
                    <td>{row.description}</td>
                    <td className="num">{formatQuantity(row.quantity_milli)}</td>
                    <td className="num">{formatMoney(row.total_minor, organization.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Tax summary"
        description="Tax names and rates come from your own configuration. Nothing is hardcoded."
        actions={
          <a className="btn btn-ghost btn-sm" href={`/api/exports/reports?section=tax&${rangeQuery(from, to)}`}>
            Export CSV
          </a>
        }
      >
        {taxes.length === 0 ? (
          <EmptyState title="No tax recorded in this period" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Tax</th>
                  <th className="num">Rate</th>
                  <th className="num">Taxable</th>
                  <th className="num">Tax</th>
                </tr>
              </thead>
              <tbody>
                {taxes.map((row, index) => (
                  <tr key={`${row.tax_name ?? "none"}-${row.tax_rate_bps}-${index}`}>
                    <td>{row.tax_name ?? "No tax"}</td>
                    <td className="num">{(row.tax_rate_bps / 100).toFixed(2)}%</td>
                    <td className="num">{formatMoney(row.taxable_minor, organization.currency)}</td>
                    <td className="num">{formatMoney(row.tax_minor, organization.currency)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Total tax</strong>
                  </td>
                  <td className="num" />
                  <td className="num" />
                  <td className="num">
                    <strong>{formatMoney(taxTotalMinor, organization.currency)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
