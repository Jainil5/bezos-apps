import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { getCustomer, listBranches, listProducts } from "@/server/repositories/shared";
import {
  listEntityReviews,
  listEntityReviewsForOrganization,
  listSubmissions,
} from "@/server/repositories/reviews";
import { COMPLAINT_STATUSES } from "@/server/services/reviews";
import { formatDateTime } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, Stars, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const RATINGS = ["1", "2", "3", "4", "5"];

function ratingFilter(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : undefined;
}

export default async function ReviewInboxPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const from = query(params, "from");
  const to = query(params, "to");
  const search = query(params, "search");
  const branchId = query(params, "branchId");
  const productId = query(params, "productId");
  const customerId = query(params, "customerId");
  const complaintStatus = query(params, "complaintStatus");
  const minRating = query(params, "minRating");
  const maxRating = query(params, "maxRating");

  const branches = listBranches(organization.id);
  const products = listProducts(organization.id);
  const customerName = (id: string) => getCustomer(organization.id, id)?.name ?? "—";

  let submissions = listSubmissions(organization.id, {
    from: from ? `${from}T00:00:00.000Z` : undefined,
    to: to ? `${to}T23:59:59.999Z` : undefined,
    search: search || undefined,
    branchId: branchId || undefined,
    customerId: customerId || undefined,
    complaintStatus: complaintStatus || undefined,
    minRating: ratingFilter(minRating),
    maxRating: ratingFilter(maxRating),
  });

  if (productId) {
    const matching = new Set(
      listEntityReviewsForOrganization(organization.id, { entityId: productId }).map(
        (review) => review.submission_id,
      ),
    );
    submissions = submissions.filter((submission) => matching.has(submission.id));
  }

  const exportQuery = new URLSearchParams();
  for (const [key, value] of Object.entries({
    from,
    to,
    search,
    branchId,
    productId,
    customerId,
    complaintStatus,
    minRating,
    maxRating,
  })) {
    if (value) exportQuery.set(key, value);
  }
  const exportHref = `/api/exports/reviews${exportQuery.size > 0 ? `?${exportQuery.toString()}` : ""}`;

  return (
    <div className="stack">
      <PageHeader
        title="Review inbox"
        description="Every submitted review, with the overall rating and the individual item reviews kept separate."
      >
        <a className="btn btn-secondary" href={exportHref}>
          Export CSV
        </a>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Filter">
        <form method="get" className="form-grid">
          {customerId ? <input type="hidden" name="customerId" value={customerId} /> : null}
          <div className="field">
            <label htmlFor="from">From</label>
            <input id="from" name="from" type="date" className="input" defaultValue={from} />
          </div>
          <div className="field">
            <label htmlFor="to">To</label>
            <input id="to" name="to" type="date" className="input" defaultValue={to} />
          </div>
          <div className="field">
            <label htmlFor="minRating">Lowest rating</label>
            <select id="minRating" name="minRating" className="select" defaultValue={minRating}>
              <option value="">Any</option>
              {RATINGS.map((rating) => (
                <option key={rating} value={rating}>
                  {rating} and above
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="maxRating">Highest rating</label>
            <select id="maxRating" name="maxRating" className="select" defaultValue={maxRating}>
              <option value="">Any</option>
              {RATINGS.map((rating) => (
                <option key={rating} value={rating}>
                  {rating} and below
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="branchId">Branch</label>
            <select id="branchId" name="branchId" className="select" defaultValue={branchId}>
              <option value="">All branches</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="productId">Product or service</label>
            <select id="productId" name="productId" className="select" defaultValue={productId}>
              <option value="">All items</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="complaintStatus">Complaint status</label>
            <select
              id="complaintStatus"
              name="complaintStatus"
              className="select"
              defaultValue={complaintStatus}
            >
              <option value="">Any</option>
              {COMPLAINT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="search">Search review text</label>
            <input id="search" name="search" className="input" defaultValue={search} />
          </div>
          <div className="row" style={{ alignItems: "end" }}>
            <button type="submit" className="btn btn-secondary btn-sm">
              Apply
            </button>
            <Link className="btn btn-ghost btn-sm" href="/reviews/inbox">
              Clear
            </Link>
          </div>
        </form>
      </Card>

      <Card
        title={`Submissions (${submissions.length})${
          customerId ? ` for ${customerName(customerId)}` : ""
        }`}
      >
        {submissions.length === 0 ? (
          <EmptyState
            title="No reviews match"
            description="Adjust the filters, or collect feedback by sharing a review link."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Customer</th>
                  <th>Overall</th>
                  <th>Items reviewed</th>
                  <th>Complaint</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {submissions.map((submission) => (
                  <tr key={submission.id}>
                    <td>{formatDateTime(submission.submitted_at, organization.timezone)}</td>
                    <td>{customerName(submission.customer_id)}</td>
                    <td>
                      <Stars rating={submission.overall_rating} />
                      {submission.overall_text ? (
                        <div className="subtle">{submission.overall_text.slice(0, 80)}</div>
                      ) : null}
                    </td>
                    <td>
                      {listEntityReviews(submission.id)
                        .map((review) => `${review.display_name} (${review.rating}/5)`)
                        .join(", ") || "—"}
                    </td>
                    <td>
                      <StatusBadge status={submission.complaint_status} />
                    </td>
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
    </div>
  );
}
