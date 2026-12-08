import type { Metadata } from "next";
import {
  getPublicReviewContext,
  markReviewLinkOpened,
  resolveReviewToken,
} from "@/server/services/reviews";
import { submitReviewAction } from "@/server/actions/reviews";
import { ReviewForm } from "@/components/review-form";
import { Feedback } from "@/components/ui";
import type { SearchParams } from "@/lib/feedback";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Share your feedback",
  description: "Tell the business how your experience was.",
  robots: { index: false, follow: false },
};

function ClosedLink({ title, message }: { title: string; message: string }) {
  return (
    <section className="card">
      <h1 className="card-title">{title}</h1>
      <p>{message}</p>
    </section>
  );
}

/**
 * Public review page. The link token is the only credential: no account, no
 * sign-in and no access to any other part of the suite.
 */
export default async function PublicReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const submitted = query.submitted === "1";
  const error = typeof query.error === "string" ? query.error : null;

  const resolved = resolveReviewToken(token);

  if (submitted || resolved.state === "already_submitted") {
    return (
      <main className="public-review">
        <section className="card">
          <h1 className="card-title">Thank you</h1>
          <p>Your feedback has been received. It goes directly to the business.</p>
          <p className="subtle">You can close this page now.</p>
        </section>
      </main>
    );
  }

  if (resolved.state === "not_found") {
    return (
      <main className="public-review">
        <ClosedLink
          title="This link is not valid"
          message="Check that you copied the whole link from the message you received."
        />
      </main>
    );
  }

  if (resolved.state === "revoked") {
    return (
      <main className="public-review">
        <ClosedLink
          title="This link is no longer active"
          message="The business cancelled this feedback request, so the link no longer works."
        />
      </main>
    );
  }

  if (resolved.state === "expired") {
    return (
      <main className="public-review">
        <ClosedLink
          title="This link has expired"
          message="The feedback window for this request has closed. Contact the business if you would still like to share your experience."
        />
      </main>
    );
  }

  markReviewLinkOpened(resolved.request);
  const context = getPublicReviewContext(resolved.request);

  return (
    <main className="public-review">
      <header className="stack" style={{ gap: "4px" }}>
        <h1 style={{ fontSize: "22px" }}>{context.organizationName}</h1>
        <p className="subtle">Thank you for taking a moment to share your experience.</p>
      </header>

      <Feedback error={error} />

      <ReviewForm
        token={token}
        action={submitReviewAction}
        customerName={context.customerName}
        entities={context.entities}
        questions={context.questions}
      />

      {context.businessEmail ? (
        <p className="subtle">
          Questions about this request? Contact {context.businessEmail}.
        </p>
      ) : null}
    </main>
  );
}
