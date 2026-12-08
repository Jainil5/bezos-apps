import { requireOrganization } from "@/server/session";
import { listFormQuestions, listReviewForms } from "@/server/repositories/reviews";
import { createReviewFormAction, createReviewQuestionAction } from "@/server/actions/reviews";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const QUESTION_TYPES = [
  "star_rating",
  "short_text",
  "long_text",
  "yes_no",
  "single_choice",
  "multi_choice",
];

export default async function ReviewFormsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const forms = listReviewForms(organization.id);

  return (
    <div className="stack">
      <PageHeader
        title="Forms & questions"
        description="Follow-up questions are configurable. The overall rating and the per-item ratings are always asked on the review page."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="New form">
          <form action={createReviewFormAction} className="stack">
            <input type="hidden" name="returnTo" value="/reviews/forms" />
            <Field label="Name" htmlFor="form-name">
              <input id="form-name" name="name" className="input" required />
            </Field>
            <Field label="Description" htmlFor="form-description">
              <input id="form-description" name="description" className="input" />
            </Field>
            <label className="checkbox-row">
              <input type="checkbox" name="isDefault" />
              <span>Use as the default form for new requests</span>
            </label>
            <div className="row">
              <SubmitButton>Create form</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Add a question" description="Questions are added to the form you choose.">
          {forms.length === 0 ? (
            <EmptyState title="Create a form first" description="Questions belong to a form." />
          ) : (
            <form action={createReviewQuestionAction} className="stack">
              <input type="hidden" name="returnTo" value="/reviews/forms" />
              <Field label="Form" htmlFor="question-form">
                <select id="question-form" name="formId" className="select" required>
                  {forms.map((form) => (
                    <option key={form.id} value={form.id}>
                      {form.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Question" htmlFor="question-text">
                <input id="question-text" name="questionText" className="input" required />
              </Field>
              <Field label="Type" htmlFor="question-type">
                <select id="question-type" name="questionType" className="select" defaultValue="long_text">
                  {QUESTION_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Options"
                htmlFor="question-option-0"
                hint="For single and multiple choice. One option per box."
              >
                <div className="stack" style={{ gap: "6px" }}>
                  {[0, 1, 2, 3].map((index) => (
                    <input
                      key={index}
                      id={`question-option-${index}`}
                      name="optionLabels"
                      className="input"
                    />
                  ))}
                </div>
              </Field>
              <label className="checkbox-row">
                <input type="checkbox" name="isRequired" />
                <span>Required — customers must answer</span>
              </label>
              <div className="row">
                <SubmitButton>Add question</SubmitButton>
              </div>
            </form>
          )}
        </Card>
      </div>

      {forms.length === 0 ? (
        <Card title="Forms">
          <EmptyState
            title="No forms yet"
            description="A request can still be created without a form — customers then see only the ratings."
          />
        </Card>
      ) : (
        forms.map((form) => {
          const questions = listFormQuestions(form.id);
          return (
            <Card
              key={form.id}
              title={form.name}
              description={form.description ?? undefined}
              actions={form.is_default === 1 ? <span className="badge">Default</span> : null}
            >
              {questions.length === 0 ? (
                <EmptyState title="No questions on this form" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Question</th>
                        <th>Type</th>
                        <th>Required</th>
                        <th>Options</th>
                      </tr>
                    </thead>
                    <tbody>
                      {questions.map((question) => (
                        <tr key={question.question_id}>
                          <td>{question.question_text}</td>
                          <td>{question.question_type.replace(/_/g, " ")}</td>
                          <td>{question.is_required === 1 ? "Yes" : "No"}</td>
                          <td>
                            {question.options.length === 0
                              ? "—"
                              : question.options.map((option) => option.label).join(", ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })
      )}

      <Card title="How collection stays neutral">
        <p className="subtle">
          Every customer who receives a link sees the same form and the same opportunity to give
          feedback. This app never routes only happy customers to public review sites, and it never
          hides the public-review option from unhappy customers.
        </p>
      </Card>
    </div>
  );
}
