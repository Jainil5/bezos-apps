import { getDb, transaction, type Db } from "@/server/db/connection";
import { newSecureToken, sha256Hex } from "@/server/db/ids";
import { addDays, nowIso, todayDateString } from "@/lib/date";
import {
  getAppSettings,
  getBusinessProfile,
  getCustomer,
  getOrganization,
  recordActivity,
  recordAuditEvent,
  setAppSettings,
} from "@/server/repositories/shared";
import { getProduct } from "@/server/repositories/shared";
import {
  findReviewRequestByTokenHash,
  getSubmissionByRequest,
  insertAnswers,
  insertEntityReviews,
  insertRequestEntities,
  insertReviewRequest,
  insertSubmission,
  listFormQuestions,
  listRequestEntities,
  listReviewForms,
  updateReviewRequest,
  updateSubmissionComplaint,
  type ReviewRequestRow,
} from "@/server/repositories/reviews";
import { runAutomations } from "./automation";

export const REVIEW_REQUEST_STATUSES = [
  "draft",
  "link_created",
  "opened",
  "submitted",
  "expired",
  "cancelled",
] as const;

export type ReviewRequestStatus = (typeof REVIEW_REQUEST_STATUSES)[number];

export interface RequestEntityInput {
  productServiceId?: string | null;
  entityType?: string;
  displayName?: string;
}

export function createReviewRequest(
  organizationId: string,
  input: {
    customerId: string;
    branchId?: string | null;
    formId?: string | null;
    source?: string;
    sourceReference?: string | null;
    channel?: string;
    consentReference?: string | null;
    entities: RequestEntityInput[];
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): ReviewRequestRow {
  const customer = getCustomer(organizationId, input.customerId, db);
  if (!customer) throw new Error("Select a customer");
  if (input.entities.length === 0) {
    throw new Error("Select at least one product, service or staff member to review");
  }

  return transaction(() => {
    const forms = listReviewForms(organizationId, db);
    const formId = input.formId ?? forms.find((form) => form.is_default === 1)?.id ?? forms[0]?.id ?? null;
    const request = insertReviewRequest(
      {
        organization_id: organizationId,
        customer_id: customer.id,
        branch_id: input.branchId ?? null,
        form_id: formId,
        source: input.source ?? "manual",
        source_reference: input.sourceReference ?? null,
        channel: input.channel ?? "link",
        status: "draft",
        token_hash: null,
        token_hint: null,
        expires_at: null,
        revoked_at: null,
        opened_at: null,
        submitted_at: null,
        consent_reference: input.consentReference ?? null,
        created_by: options.userId ?? null,
      },
      db,
    );
    insertRequestEntities(
      request.id,
      input.entities.map((entity, index) => {
        if (entity.productServiceId) {
          const product = getProduct(organizationId, entity.productServiceId, db);
          if (!product) throw new Error("Selected product or service does not exist");
          return {
            entityId: product.id,
            entityType: entity.entityType ?? "product_service",
            displayName: product.name,
            sortOrder: index,
          };
        }
        if (!entity.displayName?.trim()) {
          throw new Error("Each reviewable item needs a name");
        }
        return {
          entityId: null,
          entityType: entity.entityType ?? "other",
          displayName: entity.displayName.trim(),
          sortOrder: index,
        };
      }),
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId: customer.id,
        activityType: "review_request_created",
        sourceApp: "reviews",
        title: `Review request created for ${customer.name}`,
        entityType: "review_request",
        entityId: request.id,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "review_request.create",
        entityType: "review_request",
        entityId: request.id,
      },
      db,
    );
    return request;
  }, db);
}

/**
 * Creates the shareable review link. Only a SHA-256 hash of the token is
 * stored, so the link cannot be recovered from the database. The raw token is
 * returned once and must be copied by the user.
 */
export function generateReviewLink(
  organizationId: string,
  requestId: string,
  options: { expiresInDays?: number; baseUrl?: string; userId?: string | null } = {},
  db: Db = getDb(),
): { token: string; url: string; expiresAt: string } {
  const request = findRequestOrThrow(organizationId, requestId, db);
  if (request.status === "submitted") throw new Error("This request has already been answered");
  const token = newSecureToken(24);
  const expiresAt = `${addDays(todayDateString(), options.expiresInDays ?? 30)}T23:59:59.000Z`;
  transaction(() => {
    updateReviewRequest(
      organizationId,
      requestId,
      {
        token_hash: sha256Hex(token),
        token_hint: token.slice(-4),
        status: "link_created",
        expires_at: expiresAt,
        revoked_at: null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "review_request.link_created",
        entityType: "review_request",
        entityId: requestId,
      },
      db,
    );
  }, db);
  const base = options.baseUrl ?? "";
  return { token, url: `${base}/r/${token}`, expiresAt };
}

function findRequestOrThrow(
  organizationId: string,
  requestId: string,
  db: Db,
): ReviewRequestRow {
  const row = db
    .prepare("SELECT * FROM review_requests WHERE organization_id = ? AND id = ?")
    .get(organizationId, requestId) as ReviewRequestRow | undefined;
  if (!row) throw new Error("Review request not found");
  return row;
}

export function cancelReviewRequest(
  organizationId: string,
  requestId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const request = findRequestOrThrow(organizationId, requestId, db);
  if (request.status === "submitted") throw new Error("A submitted request cannot be cancelled");
  transaction(() => {
    updateReviewRequest(
      organizationId,
      requestId,
      { status: "cancelled", revoked_at: nowIso() },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "review_request.cancel",
        entityType: "review_request",
        entityId: requestId,
      },
      db,
    );
  }, db);
}

export function expireReviewRequest(
  organizationId: string,
  requestId: string,
  db: Db = getDb(),
): void {
  const request = findRequestOrThrow(organizationId, requestId, db);
  if (request.status === "submitted") throw new Error("A submitted request cannot expire");
  updateReviewRequest(organizationId, requestId, { status: "expired" }, db);
}

export type TokenState =
  | { state: "ok"; request: ReviewRequestRow }
  | { state: "not_found" }
  | { state: "revoked" }
  | { state: "expired" }
  | { state: "already_submitted" };

export function resolveReviewToken(token: string, db: Db = getDb()): TokenState {
  if (!token || token.length < 16) return { state: "not_found" };
  const request = findReviewRequestByTokenHash(sha256Hex(token), db);
  if (!request) return { state: "not_found" };
  if (request.revoked_at || request.status === "cancelled") return { state: "revoked" };
  if (request.status === "submitted") return { state: "already_submitted" };
  if (request.status === "expired" || (request.expires_at && request.expires_at < nowIso())) {
    if (request.status !== "expired") {
      updateReviewRequest(request.organization_id, request.id, { status: "expired" }, db);
    }
    return { state: "expired" };
  }
  return { state: "ok", request };
}

/** Marks a link as opened. Only local testing can observe this. */
export function markReviewLinkOpened(request: ReviewRequestRow, db: Db = getDb()): void {
  if (request.status !== "link_created") return;
  updateReviewRequest(
    request.organization_id,
    request.id,
    { status: "opened", opened_at: nowIso() },
    db,
  );
}

export interface PublicReviewContext {
  organizationName: string;
  businessEmail: string | null;
  customerName: string;
  entities: { entityId: string | null; entityType: string; displayName: string }[];
  questions: {
    questionId: string;
    questionText: string;
    questionType: string;
    isRequired: boolean;
    options: { label: string; value: string }[];
  }[];
}

export function getPublicReviewContext(
  request: ReviewRequestRow,
  db: Db = getDb(),
): PublicReviewContext {
  const organization = getOrganization(request.organization_id, db);
  const profile = getBusinessProfile(request.organization_id, db);
  const customer = getCustomer(request.organization_id, request.customer_id, db);
  const entities = listRequestEntities(request.id, db).map((entity) => ({
    entityId: entity.entity_id,
    entityType: entity.entity_type,
    displayName: entity.display_name,
  }));
  const questions = request.form_id
    ? listFormQuestions(request.form_id, db).map((question) => ({
        questionId: question.question_id,
        questionText: question.question_text,
        questionType: question.question_type,
        isRequired: question.is_required === 1,
        options: question.options.map((option) => ({
          label: option.label,
          value: option.value,
        })),
      }))
    : [];
  return {
    organizationName: profile?.display_name ?? organization?.name ?? "This business",
    businessEmail: profile?.email ?? null,
    customerName: customer?.name ?? "Customer",
    entities,
    questions,
  };
}

export interface ReviewSubmissionInput {
  overallRating: number;
  overallText?: string | null;
  entityReviews: {
    entityId: string | null;
    entityType: string;
    displayName: string;
    rating: number;
    reviewText?: string | null;
  }[];
  answers?: { questionId: string; answer: unknown }[];
}

function assertRating(rating: unknown, label: string): number {
  const value = Number(rating);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new Error(`${label} must be a whole number from 1 to 5`);
  }
  return value;
}

/**
 * Stores one overall review plus any number of per-entity reviews for a
 * request. A request accepts a single submission.
 */
export function submitReview(
  token: string,
  input: ReviewSubmissionInput,
  db: Db = getDb(),
): { submissionId: string; requestId: string } {
  const resolved = resolveReviewToken(token, db);
  if (resolved.state !== "ok") {
    throw new Error(`This review link is ${resolved.state.replace("_", " ")}`);
  }
  const request = resolved.request;
  if (getSubmissionByRequest(request.id, db)) {
    throw new Error("This review has already been submitted");
  }

  const overallRating = assertRating(input.overallRating, "Overall rating");
  const requestedEntities = listRequestEntities(request.id, db);
  const entityReviews = input.entityReviews.map((review) => ({
    entityId: review.entityId ?? null,
    entityType: review.entityType,
    displayName: review.displayName,
    rating: assertRating(review.rating, `Rating for ${review.displayName}`),
    reviewText: review.reviewText?.trim() || null,
  }));
  const unknownEntity = entityReviews.find(
    (review) =>
      !requestedEntities.some(
        (entity) =>
          entity.display_name === review.displayName &&
          (entity.entity_id ?? null) === review.entityId,
      ),
  );
  if (unknownEntity) {
    throw new Error(`"${unknownEntity.displayName}" was not part of this request`);
  }

  const questions = request.form_id ? listFormQuestions(request.form_id, db) : [];
  const answers = input.answers ?? [];
  for (const question of questions) {
    const answer = answers.find((entry) => entry.questionId === question.question_id);
    const isEmpty =
      answer === undefined ||
      answer.answer === null ||
      answer.answer === "" ||
      (Array.isArray(answer.answer) && answer.answer.length === 0);
    if (question.is_required === 1 && isEmpty) {
      throw new Error(`Please answer: ${question.question_text}`);
    }
  }

  return transaction(() => {
    const submission = insertSubmission(
      {
        organization_id: request.organization_id,
        request_id: request.id,
        customer_id: request.customer_id,
        overall_rating: overallRating,
        overall_text: input.overallText?.trim() || null,
        submitted_at: nowIso(),
      },
      db,
    );
    if (answers.length > 0) {
      insertAnswers(
        submission.id,
        answers.filter(
          (answer) =>
            answer.answer !== null &&
            answer.answer !== "" &&
            !(Array.isArray(answer.answer) && answer.answer.length === 0),
        ),
        db,
      );
    }
    insertEntityReviews(submission.id, request.organization_id, entityReviews, db);
    updateReviewRequest(
      request.organization_id,
      request.id,
      { status: "submitted", submitted_at: nowIso() },
      db,
    );
    recordActivity(
      {
        organizationId: request.organization_id,
        customerId: request.customer_id,
        activityType: "review_submitted",
        sourceApp: "reviews",
        title: `Review submitted (${overallRating}/5)`,
        description: input.overallText?.trim() || null,
        entityType: "review_submission",
        entityId: submission.id,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId: request.organization_id,
        action: "review.submit",
        entityType: "review_submission",
        entityId: submission.id,
      },
      db,
    );
    runAutomations(
      {
        organizationId: request.organization_id,
        trigger: "review_received",
        entityType: "review_submission",
        entityId: submission.id,
        customerId: request.customer_id,
      },
      db,
    );
    if (overallRating <= 2) {
      runAutomations(
        {
          organizationId: request.organization_id,
          trigger: "complaint_flagged",
          entityType: "review_submission",
          entityId: submission.id,
          customerId: request.customer_id,
        },
        db,
      );
    }
    return { submissionId: submission.id, requestId: request.id };
  }, db);
}

export const COMPLAINT_STATUSES = ["none", "open", "in_progress", "resolved"] as const;
export const COMPLAINT_PRIORITIES = ["low", "medium", "high", "critical"] as const;

export function updateComplaintStatus(
  organizationId: string,
  submissionId: string,
  input: { status: (typeof COMPLAINT_STATUSES)[number]; priority?: string | null },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  updateSubmissionComplaint(organizationId, submissionId, input, db);
  recordAuditEvent(
    {
      organizationId,
      userId: options.userId ?? null,
      action: "review.complaint_status",
      entityType: "review_submission",
      entityId: submissionId,
      metadata: input,
    },
    db,
  );
}

/* -------------------------------- settings ------------------------------- */

export interface ReviewsSettings {
  defaultExpiryDays: number;
  defaultChannel: string;
  defaultSource: string;
}

const DEFAULT_REVIEWS_SETTINGS: ReviewsSettings = {
  defaultExpiryDays: 30,
  defaultChannel: "link",
  defaultSource: "manual",
};

export function getReviewsSettings(
  organizationId: string,
  db: Db = getDb(),
): ReviewsSettings {
  return getAppSettings<ReviewsSettings>(
    organizationId,
    "reviews",
    DEFAULT_REVIEWS_SETTINGS,
    db,
  );
}

export function updateReviewsSettings(
  organizationId: string,
  input: Partial<ReviewsSettings>,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): ReviewsSettings {
  const current = getReviewsSettings(organizationId, db);
  const expiryDays = input.defaultExpiryDays ?? current.defaultExpiryDays;
  if (!Number.isInteger(expiryDays) || expiryDays < 1 || expiryDays > 365) {
    throw new Error("Link expiry must be between 1 and 365 days");
  }
  const next: ReviewsSettings = {
    defaultExpiryDays: expiryDays,
    defaultChannel: (input.defaultChannel ?? current.defaultChannel).trim() || "link",
    defaultSource: (input.defaultSource ?? current.defaultSource).trim() || "manual",
  };
  setAppSettings(organizationId, "reviews", next, db);
  recordAuditEvent(
    {
      organizationId,
      userId: options.userId ?? null,
      action: "reviews.settings",
      entityType: "app_settings",
      entityId: "reviews",
      metadata: next,
    },
    db,
  );
  return next;
}
