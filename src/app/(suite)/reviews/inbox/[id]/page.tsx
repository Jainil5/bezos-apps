import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import { getCustomer } from "@/server/repositories/shared";
import {
  getReviewRequest,
  getSubmission,
  listAnswers,
  listEntityReviews,
  listQuestions,
  listSubmissionNotes,
} from "@/server/repositories/reviews";
import {
  addSubmissionNoteAction,
  updateComplaintStatusAction,
} from "@/server/actions/reviews";
import { COMPLAINT_PRIORITIES, COMPLAINT_STATUSES } from "@/server/services/reviews";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, Stars, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

function formatAnswer(answerJson: string): string {
  try {
    const parsed: unknown = JSON.parse(answerJson);
    if (Array.isArray(parsed)) return parsed.map(String).join(", ");
    if (parsed === null) return "—";
    return String(parsed);
  } catch {
    return answerJson;
  }
}

export default async function ReviewSubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);

  const submission = getSubmission(organization.id, id);
  if (!submission) notFound();

  const customer = getCustomer(organization.id, submission.customer_id);
  const request = getReviewRequest(organization.id, submission.request_id);
  const entityReviews = listEntityReviews(submission.id);
  const answers = listAnswers(submission.id);
  const questions = listQuestions(organization.id);
  const notes = listSubmissionNotes(submission.id);
  const returnTo = `/reviews/inbox/${submission.id}`;
  const questionText = (questionId: string) =>
    questions.find((question) => question.id === questionId)?.question_text ?? "Question";

  return (
    <div className="stack">
      <PageHeader
        title={`Review from ${customer?.name ?? "customer"}`}
        description="The overall review and each item review are stored separately."
      >
        <Link className="btn btn-ghost" href="/reviews/inbox">
          Back to inbox
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Overall review">
        <div className="row">
          <Stars rating={submission.overall_rating} />
          <span className="subtle">{submission.overall_rating} / 5</span>
          <StatusBadge status={submission.complaint_status} />
          {submission.complaint_priority ? (
            <span className="subtle">Priority: {submission.complaint_priority}</span>
          ) : null}
        </div>
        {submission.overall_text ? <p>{submission.overall_text}</p> : <p className="subtle">No written comment.</p>}
        <p className="subtle">
          Submitted {formatDateTime(submission.submitted_at, organization.timezone)}
          {customer ? (
            <>
              {" · "}
              <Link href={`/crm/contacts/${customer.id}`}>Customer 360</Link>
            </>
          ) : null}
          {request ? (
            <>
              {" · "}
              <Link href={`/reviews/requests/${request.id}`}>
                Request{request.source_reference ? ` ${request.source_reference}` : ""}
              </Link>
            </>
          ) : null}
        </p>
      </Card>

      <Card title={`Item reviews (${entityReviews.length})`}>
        {entityReviews.length === 0 ? (
          <EmptyState title="No item reviews" description="The customer rated only the overall experience." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Type</th>
                  <th>Rating</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {entityReviews.map((review) => (
                  <tr key={review.id}>
                    <td>{review.display_name}</td>
                    <td>{review.entity_type.replace(/_/g, " ")}</td>
                    <td>
                      <Stars rating={review.rating} /> <span className="subtle">{review.rating} / 5</span>
                    </td>
                    <td>{review.review_text ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Question answers (${answers.length})`}>
        {answers.length === 0 ? (
          <EmptyState title="No answers" description="No follow-up questions were answered." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Answer</th>
                </tr>
              </thead>
              <tbody>
                {answers.map((answer) => (
                  <tr key={answer.id}>
                    <td>{questionText(answer.question_id)}</td>
                    <td>{formatAnswer(answer.answer_json)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Complaint handling"
        description="Low ratings are flagged for a person to review. Nothing is resolved automatically."
      >
        <form action={updateComplaintStatusAction} className="stack">
          <input type="hidden" name="submissionId" value={submission.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <div className="form-grid">
            <Field label="Status" htmlFor="complaint-status">
              <select
                id="complaint-status"
                name="status"
                className="select"
                defaultValue={submission.complaint_status}
              >
                {COMPLAINT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority" htmlFor="complaint-priority" hint="You decide — no automatic scoring">
              <select
                id="complaint-priority"
                name="priority"
                className="select"
                defaultValue={submission.complaint_priority ?? ""}
              >
                <option value="">No priority</option>
                {COMPLAINT_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="row">
            <SubmitButton>Save complaint status</SubmitButton>
          </div>
        </form>
        <p className="subtle">
          Assigning a responsible person and notifying a manager arrive with the backend. Safety
          concerns should be escalated to a person rather than treated as a routine label.
        </p>
      </Card>

      <Card title={`Internal notes (${notes.length})`} description="Visible only inside the suite.">
        <form action={addSubmissionNoteAction} className="stack">
          <input type="hidden" name="submissionId" value={submission.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <Field label="New note" htmlFor="note-body">
            <textarea id="note-body" name="body" className="textarea" required />
          </Field>
          <div className="row">
            <SubmitButton>Add note</SubmitButton>
          </div>
        </form>
        {notes.length === 0 ? (
          <EmptyState title="No notes yet" description="Record what was done about this review." />
        ) : (
          <div className="stack" style={{ marginTop: "12px" }}>
            {notes.map((note) => (
              <div key={note.id} className="card">
                <p>{note.body}</p>
                <span className="subtle">{formatDateTime(note.created_at, organization.timezone)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
