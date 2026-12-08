import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listQuotations } from "@/server/repositories/invoicer";
import { getCustomer } from "@/server/repositories/shared";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function QuotationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "all";
  const quotations = listQuotations(organization.id, {
    status: status === "all" ? undefined : status,
  });

  return (
    <div className="stack">
      <PageHeader
        title="Quotations"
        description="“Sent” is a manually recorded status until email delivery exists."
      >
        <Link className="btn btn-primary" href="/invoicer/quotations/new">
          New quotation
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Filter">
        <form method="get" className="row">
          <select name="status" className="select" style={{ maxWidth: "200px" }} defaultValue={status} aria-label="Status">
            {["all", "draft", "sent", "accepted", "rejected", "expired", "converted"].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
        </form>
      </Card>

      {quotations.length === 0 ? (
        <EmptyState title="No quotations" description="Create a quotation to propose work before invoicing." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Customer</th>
                <th>Issued</th>
                <th>Expires</th>
                <th className="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {quotations.map((quotation) => (
                <tr key={quotation.id}>
                  <td>
                    <Link href={`/invoicer/quotations/${quotation.id}`}>{quotation.quotation_number}</Link>
                  </td>
                  <td>{getCustomer(organization.id, quotation.customer_id)?.name ?? "—"}</td>
                  <td>{formatDate(quotation.issue_date, organization.timezone)}</td>
                  <td>{formatDate(quotation.expiry_date, organization.timezone)}</td>
                  <td className="num">{formatMoney(quotation.total_minor, quotation.currency)}</td>
                  <td>
                    <StatusBadge status={quotation.status} />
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
