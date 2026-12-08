import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";

export interface ReviewFormRow {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  status: string;
  branding_json: string | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}

export interface ReviewQuestionRow {
  id: string;
  organization_id: string;
  question_text: string;
  question_type: string;
  created_at: string;
}

export interface ReviewFormQuestionRow {
  id: string;
  form_id: string;
  question_id: string;
  sort_order: number;
  is_required: number;
}

export interface ReviewQuestionOptionRow {
  id: string;
  question_id: string;
  label: string;
  value: string;
  sort_order: number;
}

export interface ReviewRequestRow {
  id: string;
  organization_id: string;
  customer_id: string;
  branch_id: string | null;
  form_id: string | null;
  source: string;
  source_reference: string | null;
  channel: string;
  status: string;
  token_hash: string | null;
  token_hint: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  opened_at: string | null;
  submitted_at: string | null;
  consent_reference: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewRequestEntityRow {
  id: string;
  request_id: string;
  entity_id: string | null;
  entity_type: string;
  display_name: string;
  sort_order: number;
}

export interface ReviewSubmissionRow {
  id: string;
  organization_id: string;
  request_id: string;
  customer_id: string;
  overall_rating: number;
  overall_text: string | null;
  complaint_status: string;
  complaint_priority: string | null;
  submitted_at: string;
  created_at: string;
}

export interface ReviewAnswerRow {
  id: string;
  submission_id: string;
  question_id: string;
  answer_json: string;
}

export interface EntityReviewRow {
  id: string;
  submission_id: string;
  organization_id: string;
  entity_id: string | null;
  entity_type: string;
  display_name: string;
  rating: number;
  review_text: string | null;
  created_at: string;
}

export interface ReviewSubmissionNoteRow {
  id: string;
  organization_id: string;
  submission_id: string;
  body: string;
  created_by: string | null;
  created_at: string;
}

/* --------------------------------- forms --------------------------------- */

export function listReviewForms(organizationId: string, db: Db = getDb()): ReviewFormRow[] {
  return db
    .prepare("SELECT * FROM review_forms WHERE organization_id = ? ORDER BY created_at")
    .all(organizationId) as ReviewFormRow[];
}

export function getReviewForm(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): ReviewFormRow | null {
  return (
    (db
      .prepare("SELECT * FROM review_forms WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as ReviewFormRow | undefined) ?? null
  );
}

export function createReviewForm(
  organizationId: string,
  input: { name: string; description?: string | null; isDefault?: boolean },
  db: Db = getDb(),
): ReviewFormRow {
  const timestamp = nowIso();
  const row: ReviewFormRow = {
    id: newId("frm"),
    organization_id: organizationId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    status: "active",
    branding_json: null,
    is_default: input.isDefault ? 1 : 0,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO review_forms
       (id, organization_id, name, description, status, branding_json, is_default, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @description, @status, @branding_json, @is_default, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function createReviewQuestion(
  organizationId: string,
  input: { questionText: string; questionType: string },
  db: Db = getDb(),
): ReviewQuestionRow {
  const row: ReviewQuestionRow = {
    id: newId("qst"),
    organization_id: organizationId,
    question_text: input.questionText.trim(),
    question_type: input.questionType,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO review_questions (id, organization_id, question_text, question_type, created_at)
     VALUES (@id, @organization_id, @question_text, @question_type, @created_at)`,
  ).run(row);
  return row;
}

export function listQuestions(organizationId: string, db: Db = getDb()): ReviewQuestionRow[] {
  return db
    .prepare("SELECT * FROM review_questions WHERE organization_id = ? ORDER BY created_at")
    .all(organizationId) as ReviewQuestionRow[];
}

export function attachQuestionToForm(
  formId: string,
  questionId: string,
  input: { sortOrder: number; isRequired: boolean },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO review_form_questions (id, form_id, question_id, sort_order, is_required)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (form_id, question_id) DO UPDATE SET
       sort_order = excluded.sort_order, is_required = excluded.is_required`,
  ).run(newId("fq"), formId, questionId, input.sortOrder, input.isRequired ? 1 : 0);
}

export interface FormQuestionDetail {
  question_id: string;
  question_text: string;
  question_type: string;
  is_required: number;
  sort_order: number;
  options: ReviewQuestionOptionRow[];
}

export function listFormQuestions(formId: string, db: Db = getDb()): FormQuestionDetail[] {
  const rows = db
    .prepare(
      `SELECT q.id AS question_id, q.question_text, q.question_type, fq.is_required, fq.sort_order
       FROM review_form_questions fq
       JOIN review_questions q ON q.id = fq.question_id
       WHERE fq.form_id = ?
       ORDER BY fq.sort_order`,
    )
    .all(formId) as {
    question_id: string;
    question_text: string;
    question_type: string;
    is_required: number;
    sort_order: number;
  }[];
  return rows.map((row) => ({
    ...row,
    options: db
      .prepare("SELECT * FROM review_question_options WHERE question_id = ? ORDER BY sort_order")
      .all(row.question_id) as ReviewQuestionOptionRow[],
  }));
}

export function createQuestionOption(
  questionId: string,
  input: { label: string; value: string; sortOrder: number },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO review_question_options (id, question_id, label, value, sort_order)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(newId("opt"), questionId, input.label, input.value, input.sortOrder);
}

/* -------------------------------- requests ------------------------------- */

export function insertReviewRequest(
  request: Omit<ReviewRequestRow, "id" | "created_at" | "updated_at">,
  db: Db = getDb(),
): ReviewRequestRow {
  const timestamp = nowIso();
  const row: ReviewRequestRow = {
    ...request,
    id: newId("rqr"),
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO review_requests
       (id, organization_id, customer_id, branch_id, form_id, source, source_reference, channel,
        status, token_hash, token_hint, expires_at, revoked_at, opened_at, submitted_at,
        consent_reference, created_by, created_at, updated_at)
     VALUES (@id, @organization_id, @customer_id, @branch_id, @form_id, @source, @source_reference, @channel,
             @status, @token_hash, @token_hint, @expires_at, @revoked_at, @opened_at, @submitted_at,
             @consent_reference, @created_by, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function updateReviewRequest(
  organizationId: string,
  id: string,
  patch: Partial<ReviewRequestRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE review_requests SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({ ...patch, id, organization_id: organizationId, updated_at: nowIso() });
}

export function getReviewRequest(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): ReviewRequestRow | null {
  return (
    (db
      .prepare("SELECT * FROM review_requests WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as ReviewRequestRow | undefined) ?? null
  );
}

export function findReviewRequestByTokenHash(
  tokenHash: string,
  db: Db = getDb(),
): ReviewRequestRow | null {
  return (
    (db
      .prepare("SELECT * FROM review_requests WHERE token_hash = ?")
      .get(tokenHash) as ReviewRequestRow | undefined) ?? null
  );
}

export function listReviewRequests(
  organizationId: string,
  filters: { status?: string; search?: string; customerId?: string } = {},
  db: Db = getDb(),
): ReviewRequestRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM review_requests WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.search?.trim()) {
    sql += " AND (source_reference LIKE ? OR source LIKE ?)";
    const like = `%${filters.search.trim()}%`;
    params.push(like, like);
  }
  sql += " ORDER BY created_at DESC";
  return db.prepare(sql).all(...params) as ReviewRequestRow[];
}

export function insertRequestEntities(
  requestId: string,
  entities: {
    entityId: string | null;
    entityType: string;
    displayName: string;
    sortOrder: number;
  }[],
  db: Db = getDb(),
): void {
  const insert = db.prepare(
    `INSERT INTO review_request_entities
       (id, request_id, entity_id, entity_type, display_name, sort_order)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const entity of entities) {
    insert.run(
      newId("rre"),
      requestId,
      entity.entityId,
      entity.entityType,
      entity.displayName,
      entity.sortOrder,
    );
  }
}

export function listRequestEntities(
  requestId: string,
  db: Db = getDb(),
): ReviewRequestEntityRow[] {
  return db
    .prepare("SELECT * FROM review_request_entities WHERE request_id = ? ORDER BY sort_order")
    .all(requestId) as ReviewRequestEntityRow[];
}

/* ------------------------------- submissions ----------------------------- */

export function insertSubmission(
  submission: Omit<ReviewSubmissionRow, "id" | "created_at" | "complaint_status" | "complaint_priority">,
  db: Db = getDb(),
): ReviewSubmissionRow {
  const row: ReviewSubmissionRow = {
    ...submission,
    id: newId("sub"),
    complaint_status: "none",
    complaint_priority: null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO review_submissions
       (id, organization_id, request_id, customer_id, overall_rating, overall_text,
        complaint_status, complaint_priority, submitted_at, created_at)
     VALUES (@id, @organization_id, @request_id, @customer_id, @overall_rating, @overall_text,
             @complaint_status, @complaint_priority, @submitted_at, @created_at)`,
  ).run(row);
  return row;
}

export function getSubmission(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): ReviewSubmissionRow | null {
  return (
    (db
      .prepare("SELECT * FROM review_submissions WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as ReviewSubmissionRow | undefined) ?? null
  );
}

export function getSubmissionByRequest(
  requestId: string,
  db: Db = getDb(),
): ReviewSubmissionRow | null {
  return (
    (db
      .prepare("SELECT * FROM review_submissions WHERE request_id = ?")
      .get(requestId) as ReviewSubmissionRow | undefined) ?? null
  );
}

export function listSubmissions(
  organizationId: string,
  filters: {
    customerId?: string;
    branchId?: string;
    minRating?: number;
    maxRating?: number;
    complaintStatus?: string;
    search?: string;
    from?: string;
    to?: string;
  } = {},
  db: Db = getDb(),
): ReviewSubmissionRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT s.* FROM review_submissions s";
  if (filters.branchId) sql += " JOIN review_requests r ON r.id = s.request_id";
  sql += " WHERE s.organization_id = ?";
  if (filters.customerId) {
    sql += " AND s.customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.branchId) {
    sql += " AND r.branch_id = ?";
    params.push(filters.branchId);
  }
  if (filters.minRating !== undefined) {
    sql += " AND s.overall_rating >= ?";
    params.push(filters.minRating);
  }
  if (filters.maxRating !== undefined) {
    sql += " AND s.overall_rating <= ?";
    params.push(filters.maxRating);
  }
  if (filters.complaintStatus) {
    sql += " AND s.complaint_status = ?";
    params.push(filters.complaintStatus);
  }
  if (filters.search?.trim()) {
    sql += " AND (s.overall_text LIKE ? OR EXISTS (SELECT 1 FROM entity_reviews e WHERE e.submission_id = s.id AND e.review_text LIKE ?))";
    const like = `%${filters.search.trim()}%`;
    params.push(like, like);
  }
  if (filters.from) {
    sql += " AND s.submitted_at >= ?";
    params.push(filters.from);
  }
  if (filters.to) {
    sql += " AND s.submitted_at <= ?";
    params.push(filters.to);
  }
  sql += " ORDER BY s.submitted_at DESC";
  return db.prepare(sql).all(...params) as ReviewSubmissionRow[];
}

export function insertAnswers(
  submissionId: string,
  answers: { questionId: string; answer: unknown }[],
  db: Db = getDb(),
): void {
  const insert = db.prepare(
    `INSERT INTO review_answers (id, submission_id, question_id, answer_json)
     VALUES (?, ?, ?, ?)`,
  );
  for (const answer of answers) {
    insert.run(newId("ans"), submissionId, answer.questionId, JSON.stringify(answer.answer));
  }
}

export function listAnswers(submissionId: string, db: Db = getDb()): ReviewAnswerRow[] {
  return db
    .prepare("SELECT * FROM review_answers WHERE submission_id = ?")
    .all(submissionId) as ReviewAnswerRow[];
}

export function insertEntityReviews(
  submissionId: string,
  organizationId: string,
  reviews: {
    entityId: string | null;
    entityType: string;
    displayName: string;
    rating: number;
    reviewText: string | null;
  }[],
  db: Db = getDb(),
): void {
  const insert = db.prepare(
    `INSERT INTO entity_reviews
       (id, submission_id, organization_id, entity_id, entity_type, display_name, rating, review_text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const review of reviews) {
    insert.run(
      newId("erv"),
      submissionId,
      organizationId,
      review.entityId,
      review.entityType,
      review.displayName,
      review.rating,
      review.reviewText,
      nowIso(),
    );
  }
}

export function listEntityReviews(submissionId: string, db: Db = getDb()): EntityReviewRow[] {
  return db
    .prepare("SELECT * FROM entity_reviews WHERE submission_id = ? ORDER BY display_name")
    .all(submissionId) as EntityReviewRow[];
}

export function listEntityReviewsForOrganization(
  organizationId: string,
  filters: { entityId?: string; entityType?: string } = {},
  db: Db = getDb(),
): EntityReviewRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM entity_reviews WHERE organization_id = ?";
  if (filters.entityId) {
    sql += " AND entity_id = ?";
    params.push(filters.entityId);
  }
  if (filters.entityType) {
    sql += " AND entity_type = ?";
    params.push(filters.entityType);
  }
  sql += " ORDER BY created_at DESC";
  return db.prepare(sql).all(...params) as EntityReviewRow[];
}

export function updateSubmissionComplaint(
  organizationId: string,
  id: string,
  input: { status: string; priority?: string | null },
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE review_submissions SET complaint_status = ?, complaint_priority = ?
     WHERE organization_id = ? AND id = ?`,
  ).run(input.status, input.priority ?? null, organizationId, id);
}

export function addSubmissionNote(
  organizationId: string,
  submissionId: string,
  input: { body: string; createdBy?: string | null },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO review_submission_notes
       (id, organization_id, submission_id, body, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(newId("rno"), organizationId, submissionId, input.body, input.createdBy ?? null, nowIso());
}

export function listSubmissionNotes(
  submissionId: string,
  db: Db = getDb(),
): ReviewSubmissionNoteRow[] {
  return db
    .prepare("SELECT * FROM review_submission_notes WHERE submission_id = ? ORDER BY created_at DESC")
    .all(submissionId) as ReviewSubmissionNoteRow[];
}

/* ------------------------- AI analysis (read only) ----------------------- */

/**
 * The AI analysis tables exist so the product can grow into a backend, but the
 * local release never writes to them. Reads are exposed so the UI can show a
 * truthful "no analysis available yet" state instead of invented insights.
 */
export function listReviewAnalyses(
  organizationId: string,
  db: Db = getDb(),
): { id: string; submission_id: string; sentiment: string | null; created_at: string }[] {
  return db
    .prepare(
      `SELECT id, submission_id, sentiment, created_at FROM review_analyses
       WHERE organization_id = ? ORDER BY created_at DESC`,
    )
    .all(organizationId) as {
    id: string;
    submission_id: string;
    sentiment: string | null;
    created_at: string;
  }[];
}

export function listActionItems(
  organizationId: string,
  db: Db = getDb(),
): { id: string; title: string; status: string; insight: string | null }[] {
  return db
    .prepare(
      `SELECT id, title, status, insight FROM review_action_items
       WHERE organization_id = ? ORDER BY created_at DESC`,
    )
    .all(organizationId) as {
    id: string;
    title: string;
    status: string;
    insight: string | null;
  }[];
}
