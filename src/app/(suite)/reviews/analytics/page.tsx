import { requireOrganization } from "@/server/session";
import {
  branchRatingSummary,
  countUnresolvedComplaints,
  entityRatingSummary,
  overallRatingDistribution,
  reviewsOverTime,
} from "@/server/repositories/reports";
import { MIN_REVIEW_SAMPLE, averageRating, totalResponses } from "@/lib/review-stats";
import { BarChart } from "@/components/bar-chart";
import { Card, EmptyState, PageHeader, Stat, Stars } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ReviewsAnalyticsPage() {
  const { organization } = await requireOrganization();
  const distribution = overallRatingDistribution(organization.id);
  const responses = totalResponses(distribution);
  const average = averageRating(distribution);
  const overTime = reviewsOverTime(organization.id);
  const branches = branchRatingSummary(organization.id);
  const entities = entityRatingSummary(organization.id);
  const unresolved = countUnresolvedComplaints(organization.id);

  return (
    <div className="stack">
      <PageHeader
        title="Analytics & reports"
        description="Every figure is calculated from stored submissions. Averages need enough responses before they are shown."
      >
        <a className="btn btn-secondary" href="/api/exports/reviews">
          Export submissions CSV
        </a>
      </PageHeader>

      <div className="grid grid-3">
        <Stat label="Total submissions" value={responses} />
        <Stat
          label="Average overall rating"
          value={average === null ? "Not enough data" : `${average.toFixed(2)} / 5`}
          hint={average === null ? `Needs at least ${MIN_REVIEW_SAMPLE} responses` : `${responses} responses`}
        />
        <Stat label="Unresolved complaints" value={unresolved} hint="Open or in progress" />
      </div>

      <Card title="Rating distribution">
        {responses === 0 ? (
          <EmptyState title="No submissions yet" />
        ) : (
          <>
            <BarChart
              title="Responses by rating"
              rows={distribution.map((row) => ({
                label: `${row.rating} / 5`,
                value: row.count,
                valueLabel: `${row.count} (${Math.round((row.count / responses) * 100)}%)`,
              }))}
            />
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
          </>
        )}
      </Card>

      <Card title="Reviews over time" description="Grouped by month of submission.">
        {overTime.length === 0 ? (
          <EmptyState title="No submissions yet" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Submissions</th>
                  <th className="num">Average rating</th>
                </tr>
              </thead>
              <tbody>
                {overTime.map((row) => (
                  <tr key={row.period}>
                    <td>{row.period}</td>
                    <td className="num">{row.submission_count}</td>
                    <td className="num">
                      {row.submission_count < MIN_REVIEW_SAMPLE ? (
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

      <Card title="Rating by branch">
        {branches.length === 0 ? (
          <EmptyState
            title="No branch data"
            description="Attach a branch to a review request to compare locations."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th className="num">Submissions</th>
                  <th className="num">Average rating</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((row) => (
                  <tr key={row.branch_id}>
                    <td>{row.branch_name}</td>
                    <td className="num">{row.submission_count}</td>
                    <td className="num">
                      {row.submission_count < MIN_REVIEW_SAMPLE ? (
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

      <Card title="Rating by product, service or other item">
        {entities.length === 0 ? (
          <EmptyState title="No item reviews yet" />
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
                {entities.map((row, index) => (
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

      <Card title="Not available yet">
        <div className="coming-soon">
          Sentiment distribution, aspect trends, recurring issues and AI-written weekly reports need
          the analysis backend. This page shows only what the stored data supports.
        </div>
      </Card>
    </div>
  );
}
