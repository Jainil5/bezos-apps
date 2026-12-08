import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { getCustomer } from "@/server/repositories/shared";
import { listReviewRequests, listSubmissions } from "@/server/repositories/reviews";
import {
  countUnresolvedComplaints,
  entityRatingSummary,
  overallRatingDistribution,
} from "@/server/repositories/reports";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { MIN_REVIEW_SAMPLE, averageRating, totalResponses } from "@/lib/review-stats";
import { Card, EmptyState, Feedback, PageHeader, Stat, Stars, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const AWAITING_RESPONSE = new Set(["draft", "link_created", "opened"]);

export default async function ReviewsOverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);

  const distribution = overallRatingDistribution(organization.id);
  const responses = totalResponses(distribution);
  const average = averageRating(distribution);
  const requests = listReviewRequests(organization.id);
  const awaiting = requests.filter((request) => AWAITING_RESPONSE.has(request.status));
  const submissions = listSubmissions(organization.id);
  const unresolved = countUnresolvedComplaints(organization.id);
  const entities = entityRatingSummary(organization.id);
  const customerName = (id: string) => getCustomer(organization.id, id)?.name ?? "—";

  return (
    <div className="stack">
      <PageHeader
        title="Reviews AI"
        description="Collect structured feedback from customers and see what they think about each product, service, staff member or branch."
      >
        <Link className="btn btn-primary" href="/reviews/requests">
          New review request
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Submissions" value={responses} hint="All stored responses" />
        <Stat
          label="Average overall rating"
          value={average === null ? "Not enough data" : `${average.toFixed(2)} / 5`}
          hint={average === null ? `Needs at least ${MIN_REVIEW_SAMPLE} responses` : `${responses} responses`}
        />
        <Stat label="Unresolved complaints" value={unresolved} hint="Open or in progress" />
        <Stat label="Awaiting a response" value={awaiting.length} hint={`${requests.length} request(s) in total`} />
      </div>

      <Card title="Rating distribution" description="Counted from stored submissions only.">
        {responses === 0 ? (
          <EmptyState
            title="No submissions yet"
            description="Create a review request, generate a link and open it to test the customer flow."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Rating</th>
                  <th className="num">Responses</th>
                  <th className="num">Share</th>
                </tr>
              </thead>
              <tbody>
                {distribution.map((row) => (
                  <tr key={row.rating}>
                    <td>
                      <Stars rating={row.rating} /> <span className="subtle">{row.rating} / 5</span>
                    </td>
                    <td className="num">{row.count}</td>
                    <td className="num">{Math.round((row.count / responses) * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Requests awaiting a response">
        {awaiting.length === 0 ? (
          <EmptyState title="Nothing is waiting" description="Every request has been answered, expired or cancelled." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {awaiting.slice(0, 10).map((request) => (
                  <tr key={request.id}>
                    <td>{customerName(request.customer_id)}</td>
                    <td>
                      {request.source}
                      {request.source_reference ? ` · ${request.source_reference}` : ""}
                    </td>
                    <td>
                      <StatusBadge status={request.status} />
                    </td>
                    <td>{formatDateTime(request.created_at, organization.timezone)}</td>
                    <td>
                      <Link href={`/reviews/requests/${request.id}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Latest submissions">
        {submissions.length === 0 ? (
          <EmptyState title="No submissions yet" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Overall</th>
                  <th>Complaint</th>
                  <th>Submitted</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {submissions.slice(0, 8).map((submission) => (
                  <tr key={submission.id}>
                    <td>{customerName(submission.customer_id)}</td>
                    <td>
                      <Stars rating={submission.overall_rating} />
                    </td>
                    <td>
                      <StatusBadge status={submission.complaint_status} />
                    </td>
                    <td>{formatDateTime(submission.submitted_at, organization.timezone)}</td>
                    <td>
                      <Link href={`/reviews/inbox/${submission.id}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Items by rating"
        description="Averages are hidden until an item has enough reviews to be meaningful."
      >
        {entities.length === 0 ? (
          <EmptyState title="No item reviews yet" description="Customers rate individual items on the review page." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Reviews</th>
                  <th className="num">Average</th>
                </tr>
              </thead>
              <tbody>
                {entities.slice(0, 10).map((row, index) => (
                  <tr key={`${row.entity_id ?? row.display_name}-${index}`}>
                    <td>{row.display_name}</td>
                    <td className="num">{row.review_count}</td>
                    <td className="num">
                      {row.review_count < MIN_REVIEW_SAMPLE ? (
                        <span className="subtle">Not enough data</span>
                      ) : (
                        row.average_rating.toFixed(2)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Not included in this release">
        <div className="coming-soon">
          <ul className="stack" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
            <li>AI sentiment, aspect and issue analysis — the tables exist, nothing is generated.</li>
            <li>WhatsApp, email and SMS delivery — links are copied and shared manually.</li>
            <li>Google Business Profile and other public review platforms.</li>
            <li>Scheduled background processing and an external API for creating requests.</li>
          </ul>
        </div>
      </Card>
    </div>
  );
}
