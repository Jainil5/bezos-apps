import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listInvoices } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { formatMoney } from "@/lib/money";
import { formatDate, todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const STATUS_FILTERS = [
  "all",
  "draft",
  "issued",
  "partially_paid",
  "paid",
  "overdue",
  "cancelled",
  "void",
];

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "all";
  const search = query(params, "q");
  const today = todayDateString(organization.timezone);

  const invoices = listInvoices(organization.id, {
    status: status === "all" ? undefined : status,
    search: search || undefined,
  });

  return (
    <div className="stack">
      <PageHeader title="Invoices" description="Drafts can be edited. Issued invoices keep their history.">
        <Link className="btn btn-primary" href="/invoicer/invoices/new">
          New invoice
        </Link>
        <a className="btn btn-secondary" href="/api/exports/invoices">
          Export CSV
        </a>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Filters">
        <form method="get" className="row">
          <select name="status" className="select" style={{ maxWidth: "180px" }} defaultValue={status} aria-label="Status">
            {STATUS_FILTERS.map((value) => (
              <option key={value} value={value}>
                {value.replace("_", " ")}
              </option>
            ))}
          </select>
          <input
            name="q"
            className="input"
            style={{ maxWidth: "240px" }}
            placeholder="Search number or notes"
            defaultValue={search}
            aria-label="Search invoices"
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
        </form>
      </Card>

      {invoices.length === 0 ? (
        <EmptyState
          title="No invoices match"
          description="Create an invoice, or clear the filters above."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Customer</th>
                <th>Issued</th>
                <th>Due</th>
                <th className="num">Total</th>
                <th className="num">Paid</th>
                <th className="num">Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <Link href={`/invoicer/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                  </td>
                  <td>{getCustomer(organization.id, invoice.customer_id)?.name ?? "—"}</td>
                  <td>{formatDate(invoice.issue_date, organization.timezone)}</td>
                  <td>{formatDate(invoice.due_date, organization.timezone)}</td>
                  <td className="num">{formatMoney(invoice.total_minor, invoice.currency)}</td>
                  <td className="num">{formatMoney(invoice.paid_minor, invoice.currency)}</td>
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
    </div>
  );
}
