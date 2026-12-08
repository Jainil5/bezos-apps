import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listCustomers } from "@/server/repositories/shared";
import { listSubmissions } from "@/server/repositories/reviews";
import { formatDateTime } from "@/lib/date";
import { MIN_REVIEW_SAMPLE } from "@/lib/review-stats";
import { Card, EmptyState, PageHeader, Stars, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ReviewsCustomersPage() {
  const { organization } = await requireOrganization();
  const customers = listCustomers(organization.id, { limit: 500 });
  const submissions = listSubmissions(organization.id);

  const rows = customers
    .map((customer) => {
      const own = submissions.filter((submission) => submission.customer_id === customer.id);
      const total = own.reduce((sum, submission) => sum + submission.overall_rating, 0);
      return {
        customer,
        count: own.length,
        average: own.length > 0 ? total / own.length : null,
        latest: own[0]?.submitted_at ?? null,
        lowRatings: own.filter((submission) => submission.overall_rating <= 2).length,
        openComplaints: own.filter((submission) =>
          ["open", "in_progress"].includes(submission.complaint_status),
        ).length,
      };
    })
    .filter((row) => row.count > 0)
    .sort((a, b) => (b.latest ?? "").localeCompare(a.latest ?? ""));

  return (
    <div className="stack">
      <PageHeader
        title="Customers"
        description="Review history for the shared customer records used by Invoicer and CRM."
      />

      <Card title={`Customers with reviews (${rows.length})`}>
        {rows.length === 0 ? (
          <EmptyState
            title="No customer reviews yet"
            description="Once a review is submitted it appears here with the customer's full history."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Reviews</th>
                  <th className="num">Average</th>
                  <th className="num">Low ratings</th>
                  <th>Open complaints</th>
                  <th>Latest</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.customer.id}>
                    <td>
                      <Link href={`/crm/contacts/${row.customer.id}`}>{row.customer.name}</Link>
                    </td>
                    <td className="num">{row.count}</td>
                    <td className="num">
                      {row.average === null || row.count < MIN_REVIEW_SAMPLE ? (
                        <span className="subtle">Not enough data</span>
                      ) : (
                        row.average.toFixed(2)
                      )}
                    </td>
                    <td className="num">{row.lowRatings}</td>
                    <td>
                      {row.openComplaints > 0 ? (
                        <StatusBadge status="open" />
                      ) : (
                        <span className="subtle">None</span>
                      )}
                    </td>
                    <td>{formatDateTime(row.latest, organization.timezone)}</td>
                    <td>
                      <Link href={`/reviews/inbox?customerId=${row.customer.id}`}>Reviews</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Latest feedback">
        {submissions.length === 0 ? (
          <EmptyState title="Nothing submitted yet" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Customer</th>
                  <th>Overall</th>
                  <th>Comment</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {submissions.slice(0, 15).map((submission) => {
                  const customer = customers.find((entry) => entry.id === submission.customer_id);
                  return (
                    <tr key={submission.id}>
                      <td>{formatDateTime(submission.submitted_at, organization.timezone)}</td>
                      <td>{customer?.name ?? "—"}</td>
                      <td>
                        <Stars rating={submission.overall_rating} />
                      </td>
                      <td>{submission.overall_text ?? "—"}</td>
                      <td>
                        <Link href={`/reviews/inbox/${submission.id}`}>Open</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Not available yet">
        <div className="coming-soon">
          Follow-up reminders and satisfaction or retention risk indicators arrive with the backend.
          Any future risk score will be labelled as an estimate and linked to the reviews behind it.
        </div>
      </Card>
    </div>
  );
}
