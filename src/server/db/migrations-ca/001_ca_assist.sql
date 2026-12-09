-- CA Assist: bank statement ledger.
-- This schema lives in its OWN SQLite database (local/data/ca-assist.sqlite),
-- not in the suite database, because CA Assist ships as a separate product.
-- The only link to the suite is firms.external_organization_id, which lets the
-- local build reuse one sign-in while the hosted product keeps its own users.

CREATE TABLE firms (
  id TEXT PRIMARY KEY,
  external_organization_id TEXT UNIQUE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  confidence_threshold_bps INTEGER NOT NULL DEFAULT 8000,
  retention_days INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE firm_users (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  external_user_id TEXT,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ca' CHECK (role IN ('admin', 'ca', 'staff', 'viewer')),
  created_at TEXT NOT NULL,
  UNIQUE (firm_id, email)
);

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'company'
    CHECK (entity_type IN ('individual', 'proprietorship', 'partnership', 'llp', 'company', 'trust')),
  gstin TEXT,
  pan TEXT,
  business_description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_clients_firm ON clients(firm_id, status, name);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL,
  account_masked TEXT,
  account_type TEXT NOT NULL DEFAULT 'current'
    CHECK (account_type IN ('savings', 'current', 'overdraft', 'credit_card', 'cash')),
  ifsc TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_accounts_client ON accounts(client_id, status);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grp TEXT NOT NULL DEFAULT 'expense'
    CHECK (grp IN ('income', 'expense', 'transfer', 'asset', 'liability')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_categories_firm ON categories(firm_id, parent_id, name);

CREATE TABLE statements (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'parser'
    CHECK (source IN ('parser', 'csv_import', 'sample')),
  parser_name TEXT,
  parser_version TEXT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  opening_balance_minor INTEGER NOT NULL DEFAULT 0,
  closing_balance_minor INTEGER NOT NULL DEFAULT 0,
  parse_status TEXT NOT NULL DEFAULT 'parsed'
    CHECK (parse_status IN ('queued', 'parsing', 'parsed', 'failed')),
  validation_status TEXT NOT NULL DEFAULT 'not_run'
    CHECK (validation_status IN ('not_run', 'passed', 'failed')),
  validation_json TEXT,
  transaction_count INTEGER NOT NULL DEFAULT 0,
  duplicate_of TEXT REFERENCES statements(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  parsed_at TEXT
);
CREATE UNIQUE INDEX idx_statements_hash ON statements(account_id, file_hash);
CREATE INDEX idx_statements_client ON statements(firm_id, client_id, period_start);

CREATE TABLE rules (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
  pattern TEXT NOT NULL,
  field TEXT NOT NULL DEFAULT 'narration' CHECK (field IN ('narration', 'reference', 'merchant')),
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  sub_category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  mark_transfer INTEGER NOT NULL DEFAULT 0,
  confidence_bps INTEGER NOT NULL DEFAULT 9900 CHECK (confidence_bps BETWEEN 0 AND 10000),
  origin TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'learned', 'builtin')),
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (firm_id, client_id, pattern)
);
CREATE INDEX idx_rules_scope ON rules(firm_id, client_id);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  statement_id TEXT NOT NULL REFERENCES statements(id) ON DELETE CASCADE,
  posted_on TEXT NOT NULL,
  value_on TEXT,
  narration TEXT NOT NULL,
  reference TEXT,
  debit_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  balance_minor INTEGER,
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit', 'self_transfer')),
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  sub_category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  confidence_bps INTEGER,
  review_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('auto', 'reviewed', 'flagged', 'pending')),
  categorised_by TEXT NOT NULL DEFAULT 'unset'
    CHECK (categorised_by IN ('client_rule', 'firm_rule', 'parser', 'manual', 'unset')),
  merchant TEXT,
  is_transfer INTEGER NOT NULL DEFAULT 0,
  transfer_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  source_page INTEGER,
  source_line INTEGER,
  raw_text TEXT,
  rule_id TEXT REFERENCES rules(id) ON DELETE SET NULL,
  dedupe_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (statement_id, dedupe_key)
);
CREATE INDEX idx_tx_scope ON transactions(firm_id, client_id, posted_on);
CREATE INDEX idx_tx_review ON transactions(firm_id, review_status, posted_on);
CREATE INDEX idx_tx_category ON transactions(firm_id, category_id, posted_on);
CREATE INDEX idx_tx_account ON transactions(account_id, posted_on);

CREATE TABLE review_actions (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  actor_id TEXT,
  action TEXT NOT NULL,
  old_json TEXT,
  new_json TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_review_tx ON review_actions(transaction_id, created_at);

CREATE TABLE agent_queries (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
  actor_id TEXT,
  question TEXT NOT NULL,
  intent TEXT,
  query_sql TEXT,
  params_json TEXT,
  summary TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'answered'
    CHECK (status IN ('answered', 'unsupported', 'error')),
  provider TEXT NOT NULL DEFAULT 'local-rule-engine',
  model TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_agent_firm ON agent_queries(firm_id, created_at);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  actor_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_firm ON audit_events(firm_id, created_at);
