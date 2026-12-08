import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import { getCustomer } from "@/server/repositories/shared";
import {
  getReviewForm,
  getReviewRequest,
  getSubmissionByRequest,
  listFormQuestions,
  listRequestEntities,
} from "@/server/repositories/reviews";
import {
  cancelReviewRequestAction,
  expireReviewRequestAction,
  generateReviewLinkAction,
} from "@/server/actions/reviews";
import { getReviewsSettings } from "@/server/services/reviews";
import { formatDate, formatDateTime } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { ConfirmButton } from "@/components/confirm-button";
import { CopyField } from "@/components/copy-field";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, PageHeader, Stars, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

async function requestOrigin(): Promise<string> {
  const store = await headers();
  const host = store.get("x-forwarded-host") ?? store.get("host") ?? "localhost:3000";
  const protocol = store.get("x-forwarded-proto") ?? "http";
  return `${protocol}://${host}`;
}

export default async function ReviewRequestDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const queryParams = await searchParams;
  const { notice, error } = feedback(queryParams);

  const request = getReviewRequest(organization.id, id);
  if (!request) notFound();

  const customer = getCustomer(organization.id, request.customer_id);
  const entities = listRequestEntities(request.id);
  const form = request.form_id ? getReviewForm(organization.id, request.form_id) : null;
  const questions = request.form_id ? listFormQuestions(request.form_id) : [];
  const submission = getSubmissionByRequest(request.id);
  const settings = getReviewsSettings(organization.id);
  const origin = await requestOrigin();

  const freshLink = query(queryParams, "link");
  const freshExpires = query(queryParams, "expires");
  const canCreateLink = request.status !== "submitted" && request.status !== "cancelled";

  return (
    <div className="stack">
      <PageHeader
        title={`Review request for ${customer?.name ?? "customer"}`}
        description="Generate a link, copy it, and share it however you normally reach this customer."
      >
        <Link className="btn btn-ghost" href="/reviews/requests">
          All requests
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Review link">
        {freshLink ? (
          <div className="stack">
            <CopyField value={freshLink} />
            <p className="subtle">
              This is the only time the full link is shown — only its hash is stored. Copy it now.
              {freshExpires ? ` It expires on ${formatDate(freshExpires, organization.timezone)}.` : ""}
            </p>
            <p className="subtle">
              Open it in a private window to test the customer experience. No sign-in is required.
            </p>
          </div>
        ) : request.token_hash ? (
          <p className="subtle">
            A link exists for this request (ending in <code>{request.token_hint}</code>) but the full
            link cannot be recovered, because only its hash is stored. Generate a new link if you
            need to share it again.
          </p>
        ) : (
          <EmptyState title="No link yet" description="Generate a link to share with the customer." />
        )}

        {canCreateLink ? (
          <form action={generateReviewLinkAction} className="row" style={{ marginTop: "12px" }}>
            <input type="hidden" name="requestId" value={request.id} />
            <input type="hidden" name="origin" value={origin} />
            <input type="hidden" name="returnTo" value={`/reviews/requests/${request.id}`} />
            <label className="label" htmlFor="expiresInDays">
              Expires in days
            </label>
            <input
              id="expiresInDays"
              name="expiresInDays"
              type="number"
              min={1}
              max={365}
              className="input"
              defaultValue={settings.defaultExpiryDays}
              style={{ maxWidth: "110px" }}
            />
            <SubmitButton>
              {request.token_hash ? "Generate a new link" : "Generate link"}
            </SubmitButton>
          </form>
        ) : null}
        {request.token_hash && canCreateLink ? (
          <p className="subtle">Generating a new link replaces the previous one immediately.</p>
        ) : null}
      </Card>

      <div className="grid grid-2">
        <Card title="Request">
          <dl className="stack" style={{ gap: "6px", margin: 0 }}>
            <div>
              <span className="label">Status</span> <StatusBadge status={request.status} />
            </div>
            <div>
              <span className="label">Customer</span>{" "}
              {customer ? <Link href={`/crm/contacts/${customer.id}`}>{customer.name}</Link> : "—"}
            </div>
            <div>
              <span className="label">Source</span> {request.source}
              {request.source_reference ? ` · ${request.source_reference}` : ""}
            </div>
            <div>
              <span className="label">Preferred channel</span> {request.channel}
              <span className="subtle"> (recorded only — nothing is delivered)</span>
            </div>
            <div>
              <span className="label">Consent reference</span> {request.consent_reference ?? "—"}
            </div>
            <div>
              <span className="label">Created</span>{" "}
              {formatDateTime(request.created_at, organization.timezone)}
            </div>
            <div>
              <span className="label">Opened</span>{" "}
              {formatDateTime(request.opened_at, organization.timezone)}
            </div>
            <div>
              <span className="label">Expires</span>{" "}
              {formatDateTime(request.expires_at, organization.timezone)}
            </div>
            <div>
              <span className="label">Submitted</span>{" "}
              {formatDateTime(request.submitted_at, organization.timezone)}
            </div>
          </dl>
        </Card>

        <Card title="Form and questions" description={form ? form.name : "No form attached"}>
          {questions.length === 0 ? (
            <EmptyState
              title="No follow-up questions"
              description="Add questions on the Forms & Questions page."
            />
          ) : (
            <ul className="stack" style={{ gap: "6px", margin: 0, paddingLeft: "18px" }}>
              {questions.map((question) => (
                <li key={question.question_id}>
                  {question.question_text}{" "}
                  <span className="subtle">
                    ({question.question_type.replace(/_/g, " ")}
                    {question.is_required === 1 ? ", required" : ", optional"})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={`Items to review (${entities.length})`}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Type</th>
                <th>Linked record</th>
              </tr>
            </thead>
            <tbody>
              {entities.map((entity) => (
                <tr key={entity.id}>
                  <td>{entity.display_name}</td>
                  <td>{entity.entity_type.replace(/_/g, " ")}</td>
                  <td>
                    {entity.entity_id ? (
                      <Link href={`/invoicer/products`}>Shared product or service</Link>
                    ) : (
                      <span className="subtle">Not linked to a shared record</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {submission ? (
        <Card title="Response received">
          <div className="row">
            <Stars rating={submission.overall_rating} />
            <StatusBadge status={submission.complaint_status} />
            <span className="subtle">
              {formatDateTime(submission.submitted_at, organization.timezone)}
            </span>
          </div>
          {submission.overall_text ? <p>{submission.overall_text}</p> : null}
          <Link className="btn btn-secondary btn-sm" href={`/reviews/inbox/${submission.id}`}>
            Open in the review inbox
          </Link>
        </Card>
      ) : null}

      {request.status !== "submitted" && request.status !== "cancelled" ? (
        <Card title="Close this request" description="Both actions stop the link from working.">
          <div className="row">
            <ConfirmButton
              action={expireReviewRequestAction}
              fields={{ requestId: request.id, returnTo: `/reviews/requests/${request.id}` }}
              label="Mark as expired"
              confirmMessage="Mark this request as expired? The link will stop working."
              className="btn btn-secondary btn-sm"
            />
            <ConfirmButton
              action={cancelReviewRequestAction}
              fields={{ requestId: request.id, returnTo: `/reviews/requests/${request.id}` }}
              label="Cancel request"
              confirmMessage="Cancel this request? The link will stop working and cannot be restored."
            />
          </div>
        </Card>
      ) : null}

      <Card title="Status values in this release">
        <p className="subtle">
          Only statuses that can be observed locally are used: draft, link created, opened (when the
          link is opened on this installation), submitted, expired and cancelled. “Sent” and
          “delivered” are never shown, because no messaging provider reports them.
        </p>
      </Card>
    </div>
  );
}
