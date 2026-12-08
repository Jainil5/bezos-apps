"use server";

import { redirect } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  cancelReviewRequest,
  COMPLAINT_PRIORITIES,
  COMPLAINT_STATUSES,
  createReviewRequest,
  expireReviewRequest,
  generateReviewLink,
  submitReview,
  updateComplaintStatus,
  updateReviewsSettings,
  type RequestEntityInput,
  type ReviewSubmissionInput,
} from "@/server/services/reviews";
import {
  addSubmissionNote,
  attachQuestionToForm,
  createQuestionOption,
  createReviewForm,
  createReviewQuestion,
  listFormQuestions,
} from "@/server/repositories/reviews";
import { withMessage } from "./common";
import {
  checkbox,
  done,
  fail,
  integer,
  optional,
  returnTo,
  text,
  values,
} from "./common";

function readEntities(form: FormData): RequestEntityInput[] {
  const productIds = values(form, "productServiceIds");
  const customNames = values(form, "customEntityNames");
  const customTypes = values(form, "customEntityTypes");
  const entities: RequestEntityInput[] = productIds.map((productServiceId) => ({
    productServiceId,
    entityType: "product_service",
  }));
  customNames.forEach((displayName, index) => {
    entities.push({
      displayName,
      entityType: customTypes[index] || "other",
    });
  });
  return entities;
}

export async function createReviewRequestAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/reviews/requests");
  let target = back;
  try {
    const request = createReviewRequest(
      organization.id,
      {
        customerId: text(formData, "customerId"),
        branchId: optional(formData, "branchId"),
        formId: optional(formData, "formId"),
        source: text(formData, "source") || "manual",
        sourceReference: optional(formData, "sourceReference"),
        channel: text(formData, "channel") || "link",
        consentReference: optional(formData, "consentReference"),
        entities: readEntities(formData),
      },
      { userId: user.id },
    );
    target = `/reviews/requests/${request.id}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Review request created");
}

export async function generateReviewLinkAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const requestId = text(formData, "requestId");
  const back = returnTo(formData, `/reviews/requests/${requestId}`);
  let target = back;
  try {
    const origin = text(formData, "origin");
    const link = generateReviewLink(organization.id, requestId, {
      expiresInDays: integer(formData, "expiresInDays", 30),
      baseUrl: origin,
      userId: user.id,
    });
    const params = new URLSearchParams({
      link: link.url,
      expires: link.expiresAt,
    });
    target = `${back.split("?")[0]}?${params.toString()}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Review link created. Copy it now — only its hash is stored.");
}

export async function cancelReviewRequestAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const requestId = text(formData, "requestId");
  const back = returnTo(formData, `/reviews/requests/${requestId}`);
  try {
    cancelReviewRequest(organization.id, requestId, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Request cancelled. The link no longer works.");
}

export async function expireReviewRequestAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const requestId = text(formData, "requestId");
  const back = returnTo(formData, `/reviews/requests/${requestId}`);
  try {
    expireReviewRequest(organization.id, requestId);
  } catch (error) {
    fail(back, error);
  }
  done(back, "Request marked as expired");
}

export async function updateComplaintStatusAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const submissionId = text(formData, "submissionId");
  const back = returnTo(formData, `/reviews/inbox/${submissionId}`);
  try {
    const status = text(formData, "status") as (typeof COMPLAINT_STATUSES)[number];
    if (!COMPLAINT_STATUSES.includes(status)) throw new Error("Unknown complaint status");
    const priority = optional(formData, "priority");
    if (priority && !COMPLAINT_PRIORITIES.includes(priority as (typeof COMPLAINT_PRIORITIES)[number])) {
      throw new Error("Unknown priority");
    }
    updateComplaintStatus(organization.id, submissionId, { status, priority }, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Complaint status updated");
}

export async function addSubmissionNoteAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const submissionId = text(formData, "submissionId");
  const back = returnTo(formData, `/reviews/inbox/${submissionId}`);
  try {
    const body = text(formData, "body");
    if (!body) throw new Error("Write a note first");
    addSubmissionNote(organization.id, submissionId, { body, createdBy: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Internal note added");
}

export async function createReviewFormAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/reviews/forms");
  try {
    const name = text(formData, "name");
    if (!name) throw new Error("Form name is required");
    createReviewForm(organization.id, {
      name,
      description: optional(formData, "description"),
      isDefault: checkbox(formData, "isDefault"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Form created");
}

export async function createReviewQuestionAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/reviews/forms");
  try {
    const formId = text(formData, "formId");
    const questionText = text(formData, "questionText");
    if (!formId) throw new Error("Choose a form");
    if (!questionText) throw new Error("Question text is required");
    const question = createReviewQuestion(organization.id, {
      questionText,
      questionType: text(formData, "questionType") || "long_text",
    });
    const sortOrder = listFormQuestions(formId).length;
    attachQuestionToForm(formId, question.id, {
      sortOrder,
      isRequired: checkbox(formData, "isRequired"),
    });
    const optionLabels = values(formData, "optionLabels");
    optionLabels.forEach((label, index) => {
      createQuestionOption(question.id, {
        label,
        value: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
        sortOrder: index,
      });
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Question added to the form");
}

/**
 * Public submission. No session is required: the token is the only
 * credential, and it can be used once.
 */
export async function submitReviewAction(formData: FormData): Promise<void> {
  const token = text(formData, "token");
  const back = `/r/${token}`;
  try {
    const entityIds = formData.getAll("entity_id").map(String);
    const entityTypes = formData.getAll("entity_type").map(String);
    const entityNames = formData.getAll("entity_name").map(String);
    const entityTexts = formData.getAll("entity_text").map(String);

    const entityReviews: ReviewSubmissionInput["entityReviews"] = [];
    entityNames.forEach((displayName, index) => {
      // One radio group per entity keeps the submitted ratings aligned.
      const rating = text(formData, `entity_rating_${index}`);
      if (!rating) return;
      entityReviews.push({
        entityId: entityIds[index] ? entityIds[index] : null,
        entityType: entityTypes[index] || "other",
        displayName,
        rating: Number(rating),
        reviewText: entityTexts[index] || null,
      });
    });

    const questionIds = formData.getAll("question_id").map(String);
    const answers = questionIds
      .map((questionId) => ({
        questionId,
        answer: formData.getAll(`answer_${questionId}`).map(String).filter(Boolean),
      }))
      .map((entry) => ({
        questionId: entry.questionId,
        answer: entry.answer.length === 1 ? entry.answer[0] : entry.answer,
      }));

    submitReview(token, {
      overallRating: Number(text(formData, "overallRating")),
      overallText: optional(formData, "overallText"),
      entityReviews,
      answers,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not submit the review";
    redirect(withMessage(back, "error", message));
  }
  redirect(`${back}?submitted=1`);
}

export async function updateReviewsSettingsAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/reviews/settings");
  try {
    updateReviewsSettings(
      organization.id,
      {
        defaultExpiryDays: integer(formData, "defaultExpiryDays", 30),
        defaultChannel: text(formData, "defaultChannel"),
        defaultSource: text(formData, "defaultSource"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Reviews settings saved");
}
