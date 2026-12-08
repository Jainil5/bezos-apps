import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listActionItems, listReviewAnalyses } from "@/server/repositories/reviews";
import { listSubmissions } from "@/server/repositories/reviews";
import { formatDateTime } from "@/lib/date";
import { Card, EmptyState, PageHeader, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * AI analysis is a backend capability. The tables and this screen exist so the
 * product can grow into it, but nothing here is ever generated locally.
 */
export default async function ReviewsInsightsPage() {
  const { organization } = await requireOrganization();
  const analyses = listReviewAnalyses(organization.id);
  const actionItems = listActionItems(organization.id);
  const submissions = listSubmissions(organization.id);

  return (
    <div className="stack">
      <PageHeader
        title="AI insights"
        description="Sentiment, aspects, recurring issues and suggested actions — none of it is generated in this local release."
      />

      <div className="grid grid-3">
        <Stat label="Stored analyses" value={analyses.length} hint="Written by the analysis backend" />
        <Stat label="Action items" value={actionItems.length} hint="Suggested by the analysis backend" />
        <Stat label="Reviews available to analyse" value={submissions.length} />
      </div>

      <Card title="Analysis">
        {analyses.length === 0 ? (
          <EmptyState
            title="No analysis available"
            description="No review has been analysed, so there is nothing to show. This page never invents sentiment, summaries or issues."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Review</th>
                  <th>Sentiment</th>
                  <th>Analysed</th>
                </tr>
              </thead>
              <tbody>
                {analyses.map((analysis) => (
                  <tr key={analysis.id}>
                    <td>
                      <Link href={`/reviews/inbox/${analysis.submission_id}`}>Source review</Link>
                    </td>
                    <td>{analysis.sentiment ?? "—"}</td>
                    <td>{formatDateTime(analysis.created_at, organization.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Suggested actions">
        {actionItems.length === 0 ? (
          <EmptyState
            title="No action items"
            description="Recommendations appear here once the backend has analysed reviews. They are always reviewable and never change operations automatically."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Insight</th>
                </tr>
              </thead>
              <tbody>
                {actionItems.map((item) => (
                  <tr key={item.id}>
                    <td>{item.title}</td>
                    <td>{item.status}</td>
                    <td>{item.insight ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="What the analysis layer will add">
        <div className="coming-soon">
          <ul className="stack" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
            <li>Overall sentiment, criticality and urgency per review.</li>
            <li>Aspect-level sentiment for each item review, with the customer’s own words as evidence.</li>
            <li>Recurring issues and topics across a date range, with sample sizes shown.</li>
            <li>Branch and product comparisons explained from aggregated data.</li>
            <li>Weekly customer-experience reports and evidence-linked recommendations.</li>
          </ul>
          <p style={{ marginBottom: 0 }}>
            Original review text stays immutable: reanalysis creates a new version instead of
            overwriting history.
          </p>
        </div>
      </Card>

      <Card title="What you can use today">
        <p className="subtle">
          Ratings, counts, complaint status and every written comment are available now in the{" "}
          <Link href="/reviews/inbox">review inbox</Link> and{" "}
          <Link href="/reviews/analytics">analytics</Link>.
        </p>
      </Card>
    </div>
  );
}
