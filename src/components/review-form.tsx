"use client";

import { useState } from "react";
import { SubmitButton } from "./submit-button";

interface Entity {
  entityId: string | null;
  entityType: string;
  displayName: string;
}

interface Question {
  questionId: string;
  questionText: string;
  questionType: string;
  isRequired: boolean;
  options: { label: string; value: string }[];
}

export function ReviewForm({
  token,
  action,
  customerName,
  entities,
  questions,
}: {
  token: string;
  action: (formData: FormData) => Promise<void>;
  customerName: string;
  entities: Entity[];
  questions: Question[];
}) {
  const [overall, setOverall] = useState<number | null>(null);

  return (
    <form action={action} className="stack">
      <input type="hidden" name="token" value={token} />

      <fieldset className="card" style={{ border: "none", margin: 0, padding: 0 }}>
        <legend className="card-title">How was your overall experience?</legend>
        <p className="subtle">Hi {customerName}, your honest feedback helps this business improve.</p>
        <div className="rating-group" role="radiogroup" aria-label="Overall rating">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="rating-option">
              <input
                type="radio"
                name="overallRating"
                value={value}
                required
                checked={overall === value}
                onChange={() => setOverall(value)}
              />
              <span>{value}</span>
            </label>
          ))}
        </div>
        <div className="field">
          <label htmlFor="overallText">Anything you would like to add? (optional)</label>
          <textarea id="overallText" name="overallText" className="textarea" />
        </div>
      </fieldset>

      {entities.length > 0 ? (
        <section className="stack">
          <h2 className="card-title">Rate each item</h2>
          <p className="subtle">Skip any item you did not experience.</p>
          {entities.map((entity, index) => (
            <div key={`${entity.entityId ?? entity.displayName}-${index}`} className="card">
              <input type="hidden" name="entity_id" value={entity.entityId ?? ""} />
              <input type="hidden" name="entity_type" value={entity.entityType} />
              <input type="hidden" name="entity_name" value={entity.displayName} />
              <strong>{entity.displayName}</strong>
              <div className="rating-group" role="radiogroup" aria-label={`Rating for ${entity.displayName}`}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <label key={value} className="rating-option">
                    <input type="radio" name={`entity_rating_${index}`} value={value} />
                    <span>{value}</span>
                  </label>
                ))}
              </div>
              <div className="field">
                <label htmlFor={`entity_text_${index}`}>Comment (optional)</label>
                <input id={`entity_text_${index}`} name="entity_text" className="input" />
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {questions.length > 0 ? (
        <section className="stack">
          <h2 className="card-title">A few more questions</h2>
          {questions.map((question) => (
            <div key={question.questionId} className="card">
              <input type="hidden" name="question_id" value={question.questionId} />
              <div className="field">
                <label htmlFor={`answer_${question.questionId}`}>
                  {question.questionText}
                  {question.isRequired ? " *" : " (optional)"}
                </label>
                {question.questionType === "long_text" ? (
                  <textarea
                    id={`answer_${question.questionId}`}
                    name={`answer_${question.questionId}`}
                    className="textarea"
                    required={question.isRequired}
                  />
                ) : question.questionType === "star_rating" ? (
                  <div
                    className="rating-group"
                    role="radiogroup"
                    aria-label={question.questionText}
                  >
                    {[1, 2, 3, 4, 5].map((value) => (
                      <label key={value} className="rating-option">
                        <input
                          type="radio"
                          name={`answer_${question.questionId}`}
                          value={value}
                          required={question.isRequired}
                        />
                        <span>{value}</span>
                      </label>
                    ))}
                  </div>
                ) : question.questionType === "yes_no" ? (
                  <div className="row">
                    {["yes", "no"].map((value) => (
                      <label key={value} className="checkbox-row">
                        <input
                          type="radio"
                          name={`answer_${question.questionId}`}
                          value={value}
                          required={question.isRequired}
                        />
                        {value}
                      </label>
                    ))}
                  </div>
                ) : question.questionType === "single_choice" ? (
                  <div className="stack" style={{ gap: "6px" }}>
                    {question.options.map((option) => (
                      <label key={option.value} className="checkbox-row">
                        <input
                          type="radio"
                          name={`answer_${question.questionId}`}
                          value={option.value}
                          required={question.isRequired}
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                ) : question.questionType === "multi_choice" ? (
                  <div className="stack" style={{ gap: "6px" }}>
                    {question.options.map((option) => (
                      <label key={option.value} className="checkbox-row">
                        <input
                          type="checkbox"
                          name={`answer_${question.questionId}`}
                          value={option.value}
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                ) : (
                  <input
                    id={`answer_${question.questionId}`}
                    name={`answer_${question.questionId}`}
                    className="input"
                    required={question.isRequired}
                  />
                )}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="row">
        <SubmitButton pendingLabel="Submitting…">Submit feedback</SubmitButton>
      </div>
      <p className="subtle">
        Your feedback goes directly to the business. Nothing is published publicly from this form.
      </p>
    </form>
  );
}
