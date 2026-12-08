import { getCurrentSession } from "@/server/session";
import { getCustomer } from "@/server/repositories/shared";
import {
  listEntityReviews,
  listEntityReviewsForOrganization,
  listSubmissions,
} from "@/server/repositories/reviews";
import { csvResponse, toCsv } from "@/server/services/csv";

export const dynamic = "force-dynamic";

function ratingFilter(value: string | null): number | undefined {
  const parsed = Number(value);
  return value && Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : undefined;
}

/** CSV export of review submissions, using the same filters as the inbox. */
export async function GET(request: Request): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Sign in required", { status: 401 });
  const { organization } = session;

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const search = url.searchParams.get("search");
  const branchId = url.searchParams.get("branchId");
  const productId = url.searchParams.get("productId");
  const customerId = url.searchParams.get("customerId");
  const complaintStatus = url.searchParams.get("complaintStatus");
  const minRating = ratingFilter(url.searchParams.get("minRating"));
  const maxRating = ratingFilter(url.searchParams.get("maxRating"));

  let submissions = listSubmissions(organization.id, {
    from: from ? `${from}T00:00:00.000Z` : undefined,
    to: to ? `${to}T23:59:59.999Z` : undefined,
    search: search || undefined,
    branchId: branchId || undefined,
    customerId: customerId || undefined,
    complaintStatus: complaintStatus || undefined,
    minRating,
    maxRating,
  });

  if (productId) {
    const matching = new Set(
      listEntityReviewsForOrganization(organization.id, { entityId: productId }).map(
        (review) => review.submission_id,
      ),
    );
    submissions = submissions.filter((submission) => matching.has(submission.id));
  }

  const rows: (string | number | null)[][] = [
    [
      "submitted_at",
      "customer",
      "overall_rating",
      "overall_text",
      "complaint_status",
      "complaint_priority",
      "item_reviews",
    ],
    ...submissions.map((submission) => [
      submission.submitted_at,
      getCustomer(organization.id, submission.customer_id)?.name ?? null,
      submission.overall_rating,
      submission.overall_text,
      submission.complaint_status,
      submission.complaint_priority,
      listEntityReviews(submission.id)
        .map((review) => `${review.display_name}: ${review.rating}/5${review.review_text ? ` — ${review.review_text}` : ""}`)
        .join(" | "),
    ]),
  ];

  return csvResponse(toCsv(rows), `reviews-${new Date().toISOString().slice(0, 10)}.csv`);
}
