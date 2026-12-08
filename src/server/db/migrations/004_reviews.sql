-- 004_reviews.sql
-- Reviews AI owns review requests, public submissions, per-entity reviews,
-- form configuration and the (currently empty) AI analysis tables.
-- Raw customer feedback is immutable; AI analysis is stored separately and
-- versioned so re-analysis never overwrites history.

CREATE TABLE review_forms (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  branding_json TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_questions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type TEXT NOT NULL DEFAULT 'short_text',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_form_questions (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL REFERENCES review_forms(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES review_questions(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_required INTEGER NOT NULL DEFAULT 0,
  UNIQUE (form_id, question_id)
);

CREATE TABLE review_question_options (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES review_questions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE review_requests (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
  form_id TEXT REFERENCES review_forms(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  source_reference TEXT,
  channel TEXT NOT NULL DEFAULT 'link',
  status TEXT NOT NULL DEFAULT 'draft',
  token_hash TEXT,
  token_hint TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  opened_at TEXT,
  submitted_at TEXT,
  consent_reference TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_request_entities (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES review_requests(id) ON DELETE CASCADE,
  entity_id TEXT,
  entity_type TEXT NOT NULL DEFAULT 'product_service',
  display_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE message_deliveries (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES review_requests(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  recipient TEXT,
  status TEXT NOT NULL,
  sent_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_submissions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL UNIQUE REFERENCES review_requests(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  overall_rating INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  overall_text TEXT,
  complaint_status TEXT NOT NULL DEFAULT 'none',
  complaint_priority TEXT,
  submitted_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_answers (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES review_questions(id) ON DELETE CASCADE,
  answer_json TEXT NOT NULL,
  UNIQUE (submission_id, question_id)
);

CREATE TABLE entity_reviews (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE CASCADE,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_id TEXT,
  entity_type TEXT NOT NULL DEFAULT 'product_service',
  display_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (submission_id, entity_id, entity_type)
);

CREATE TABLE review_media (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE CASCADE,
  entity_review_id TEXT REFERENCES entity_reviews(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'image',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_submission_notes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- AI analysis tables: schema only. No rows are written until a real analysis
-- service exists; the UI must never fabricate these values.
CREATE TABLE review_analysis_versions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  ai_model TEXT NOT NULL,
  prompt_version TEXT,
  analysis_version TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_analyses (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE CASCADE,
  sentiment TEXT,
  sentiment_score REAL,
  critical_score REAL,
  urgency TEXT,
  review_summary TEXT,
  key_positive_points TEXT,
  key_negative_points TEXT,
  customer_intent TEXT,
  language TEXT,
  ai_model TEXT,
  analysis_version TEXT,
  version_id TEXT REFERENCES review_analysis_versions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE entity_review_analyses (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_review_id TEXT NOT NULL REFERENCES entity_reviews(id) ON DELETE CASCADE,
  entity_id TEXT,
  sentiment TEXT,
  sentiment_score REAL,
  critical_score REAL,
  summary TEXT,
  aspects_json TEXT,
  identified_issues_json TEXT,
  recommendations_json TEXT,
  ai_model TEXT,
  analysis_version TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_topics (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_review_id TEXT REFERENCES entity_reviews(id) ON DELETE CASCADE,
  submission_id TEXT REFERENCES review_submissions(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  sentiment TEXT,
  evidence TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_action_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  insight TEXT,
  evidence_json TEXT,
  suggested_actions TEXT,
  status TEXT NOT NULL DEFAULT 'suggested',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE review_analysis_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  submission_id TEXT REFERENCES review_submissions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started',
  error TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at TEXT
);

CREATE INDEX idx_review_requests_org ON review_requests(organization_id, status, created_at DESC);
CREATE INDEX idx_review_requests_customer ON review_requests(customer_id);
CREATE INDEX idx_review_requests_token ON review_requests(token_hash);
CREATE INDEX idx_request_entities ON review_request_entities(request_id, sort_order);
CREATE INDEX idx_submissions_org ON review_submissions(organization_id, submitted_at DESC);
CREATE INDEX idx_submissions_customer ON review_submissions(customer_id);
CREATE INDEX idx_entity_reviews_submission ON entity_reviews(submission_id);
CREATE INDEX idx_entity_reviews_entity ON entity_reviews(organization_id, entity_id, entity_type);
CREATE INDEX idx_review_answers_submission ON review_answers(submission_id);
CREATE INDEX idx_form_questions ON review_form_questions(form_id, sort_order);
CREATE INDEX idx_analyses_submission ON review_analyses(submission_id);
CREATE INDEX idx_action_items_org ON review_action_items(organization_id, status);
