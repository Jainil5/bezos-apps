import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listProducts } from "@/server/repositories/shared";
import { listEntityReviewsForOrganization } from "@/server/repositories/reviews";
import { entityRatingSummary } from "@/server/repositories/reports";
import { formatDate } from "@/lib/date";
import { MIN_REVIEW_SAMPLE } from "@/lib/review-stats";
import { query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, PageHeader, Stars } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ReviewsProductsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const selectedId = query(params, "productId");

  const products = listProducts(organization.id, { includeInactive: true });
  const summary = entityRatingSummary(organization.id);
  const linked = summary.filter((row) => row.entity_id !== null);
  const unlinked = summary.filter((row) => row.entity_id === null);
  const selectedProduct = products.find((product) => product.id === selectedId) ?? null;

  const summaryFor = (productId: string) =>
    linked.find((row) => row.entity_id === productId) ?? null;

  const selectedReviews = selectedProduct
    ? listEntityReviewsForOrganization(organization.id, { entityId: selectedProduct.id })
    : [];

  const trend = new Map<string, { count: number; total: number }>();
  for (const review of selectedReviews) {
    const period = review.created_at.slice(0, 7);
    const entry = trend.get(period) ?? { count: 0, total: 0 };
    entry.count += 1;
    entry.total += review.rating;
    trend.set(period, entry);
  }
  const trendRows = [...trend.entries()].sort(([a], [b]) => a.localeCompare(b));

  const rated = summary.filter((row) => row.review_count >= MIN_REVIEW_SAMPLE);
  const best = [...rated].sort((a, b) => b.average_rating - a.average_rating).slice(0, 3);
  const lowest = [...rated].sort((a, b) => a.average_rating - b.average_rating).slice(0, 3);

  return (
    <div className="stack">
      <PageHeader
        title="Products & services"
        description="Item-level ratings come from the separate per-item reviews, not from the overall score."
      />

      <Card title="Best and lowest rated" description={`Only items with at least ${MIN_REVIEW_SAMPLE} reviews are ranked.`}>
        {rated.length === 0 ? (
          <EmptyState
            title="Not enough data"
            description={`No item has ${MIN_REVIEW_SAMPLE} or more reviews yet.`}
          />
        ) : (
          <div className="grid grid-2">
            <div>
              <h3 className="card-title">Highest</h3>
              <ul className="stack" style={{ gap: "4px", margin: 0, paddingLeft: "18px" }}>
                {best.map((row, index) => (
                  <li key={`best-${row.entity_id ?? row.display_name}-${index}`}>
                    {row.display_name} — {row.average_rating.toFixed(2)} / 5 ({row.review_count} reviews)
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="card-title">Lowest</h3>
              <ul className="stack" style={{ gap: "4px", margin: 0, paddingLeft: "18px" }}>
                {lowest.map((row, index) => (
                  <li key={`low-${row.entity_id ?? row.display_name}-${index}`}>
                    {row.display_name} — {row.average_rating.toFixed(2)} / 5 ({row.review_count} reviews)
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Card>

      <Card title={`Shared products and services (${products.length})`}>
        {products.length === 0 ? (
          <EmptyState title="No products or services" description="Add them in Invoicer or CRM." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th className="num">Reviews</th>
                  <th className="num">Average</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const row = summaryFor(product.id);
                  return (
                    <tr key={product.id}>
                      <td>{product.name}</td>
                      <td>{product.type}</td>
                      <td className="num">{row?.review_count ?? 0}</td>
                      <td className="num">
                        {!row || row.review_count < MIN_REVIEW_SAMPLE ? (
                          <span className="subtle">Not enough data</span>
                        ) : (
                          row.average_rating.toFixed(2)
                        )}
                      </td>
                      <td>
                        <Link href={`/reviews/products?productId=${product.id}`}>Reviews</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selectedProduct ? (
        <>
          <Card
            title={`Reviews for ${selectedProduct.name}`}
            description={`${selectedReviews.length} item review(s). Each row links to the full submission.`}
            actions={
              <Link className="btn btn-ghost btn-sm" href="/reviews/products">
                Clear selection
              </Link>
            }
          >
            {selectedReviews.length === 0 ? (
              <EmptyState title="No reviews for this item yet" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Rating</th>
                      <th>Comment</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {selectedReviews.map((review) => (
                      <tr key={review.id}>
                        <td>{formatDate(review.created_at, organization.timezone)}</td>
                        <td>
                          <Stars rating={review.rating} />{" "}
                          <span className="subtle">{review.rating} / 5</span>
                        </td>
                        <td>{review.review_text ?? "—"}</td>
                        <td>
                          <Link href={`/reviews/inbox/${review.submission_id}`}>Source review</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Rating trend" description="Monthly average for the selected item.">
            {trendRows.length === 0 ? (
              <EmptyState title="Not enough data" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th className="num">Reviews</th>
                      <th className="num">Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trendRows.map(([period, entry]) => (
                      <tr key={period}>
                        <td>{period}</td>
                        <td className="num">{entry.count}</td>
                        <td className="num">
                          {entry.count < MIN_REVIEW_SAMPLE ? (
                            <span className="subtle">Not enough data</span>
                          ) : (
                            (entry.total / entry.count).toFixed(2)
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}

      <Card
        title={`Other reviewed items (${unlinked.length})`}
        description="Staff, experiences and anything else that is not a shared product or service."
      >
        {unlinked.length === 0 ? (
          <EmptyState title="Nothing here yet" />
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
                {unlinked.map((row, index) => (
                  <tr key={`${row.display_name}-${index}`}>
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
          Most common positive and negative aspects per item appear once AI analysis runs on the
          backend. Until then, every figure on this page is a count or average of the stored
          ratings, and each one links back to its source reviews.
        </div>
      </Card>
    </div>
  );
}
