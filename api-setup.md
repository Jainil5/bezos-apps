# Backend API integration plan

This document describes how the local-first Bezos Business Suite will connect to a
hosted backend later: which routes we intend to add, what data leaves the device on
each call, what comes back, and which local tables receive the result.

It is a plan, not a working feature. Nothing in the current build contacts a remote
service. Every integration point below is either absent or shown in the UI as
"Coming later" / recorded as `skipped`.

- Status: draft, for review before any backend work starts
- Applies to: Phase 4 of the project spec (backend and integrations)
- Owner decision locked in advance: the local app stays the source of truth for
  money, customer identity and review text. A backend may add derived data
  (analysis, delivery status, enrichment) but never rewrite financial or feedback
  truth.

---

## 1. Where things stand today

| Capability | Local build | Backend build |
| --- | --- | --- |
| Customer, company, product master | SQLite, shared across all three apps | Synced, org-scoped |
| Invoices, quotations, payments | Full ledger in SQLite | Unchanged — Invoicer stays the financial source of truth |
| CRM (leads, deals, tasks, inbox, campaigns) | Records + drafts only | Adds real sending, enrichment |
| Review collection | Local links, public form, submissions | Adds provider delivery, platform ingestion |
| AI analysis | Tables exist, never written, UI says "Not available yet" | Filled by the analysis service only |
| Messaging (WhatsApp, email, SMS) | Manual records, labelled "recorded only" | Real delivery with provider statuses |
| Attachments | Files on this machine only | Object storage, same `attachments` rows |
| CA Assist ledger (separate SQLite file) | Statements in via the parser contract, rules, review queue, Ask AI from SQL | Adds the statement parser service and, optionally, a model behind the question → query step |

Placeholder tables already created and currently unused, which is exactly where
backend results land:

| Table | Will hold |
| --- | --- |
| `message_deliveries` | Provider delivery attempts and statuses |
| `review_analysis_jobs` | Queued/completed/failed analysis runs |
| `review_analyses`, `review_analysis_versions` | Layer 1 and 3 output (overall, business) |
| `entity_review_analyses` | Layer 2 output (per product/service aspects) |
| `review_topics` | Topic/aspect vocabulary used by the analyses |
| `review_action_items` | Layer 4 recommendations, owner, status |
| `automation_runs` | Already used locally; external actions currently log `skipped` |

## 2. Non-negotiable rules for every integration

1. **No claimed success without a provider response.** A message is `queued`,
   `sent`, `delivered`, `read` or `failed` only when the provider reports it.
   Until then the UI keeps saying *Nothing was sent*.
2. **No AI output without an AI job.** Analysis rows are written only by a job with
   a stored `job_id`, model identifier, input hash and timestamp. Manual edits are
   versions, never overwrites.
3. **Consent before contact.** A contact without `consent_to_message` (or with an
   opt-out) is filtered out of every audience before an outbound call.
4. **Organization scoping on every request.** The backend token is bound to one
   organization; a payload that names an id from another organization is rejected.
5. **Human approval for outbound.** Agent-drafted messages, replies and
   recommendations stay drafts until a person approves them.
6. **Failures are visible.** A failed job or delivery shows the provider error text
   in-app and keeps the previous state; it never degrades into a fake success.
7. **Local-first still works offline.** If `BEZOS_API_BASE_URL` is unset, every
   integration control renders as unavailable, exactly as it does now.

## 3. Configuration

```bash
# .env.local — all optional; absence disables the feature rather than breaking the app
BEZOS_API_BASE_URL=https://api.example.bezos          # backend root
BEZOS_API_KEY=...                                     # server-only secret, never sent to the browser
BEZOS_API_WEBHOOK_SECRET=...                          # HMAC key for inbound webhooks
BEZOS_API_TIMEOUT_MS=8000
BEZOS_APP_BASE_URL=http://localhost:3100              # used in outbound links
BEZOS_CA_DB_PATH=...                                  # CA Assist ledger file (default local/data/ca-assist.sqlite)
BEZOS_CA_INGEST_TOKEN=...                             # shared secret for /api/ca writes; unset means no machine access at all
```

Secrets live in the server environment only. They are never written to SQLite,
never returned from a server action, never referenced from a client component.

Every outbound call carries:

```
Authorization: Bearer $BEZOS_API_KEY
X-Bezos-Organization: <organization_id>
X-Bezos-Request-Id: <uuid per call, echoed back for tracing>
Idempotency-Key: <uuid, required for every write>
Content-Type: application/json
```

All money crosses the wire as integer minor units, all dates as UTC ISO-8601, all
quantities as integer thousandths — the same conventions the local database uses.
No currency strings, no formatted numbers, no timezone-shifted timestamps.

## 4. Data we send out, per route

### 4.1 Review delivery (WhatsApp / email / SMS)

```
POST /v1/messages/review-request
```

Sent when the user clicks *Send* on a review request that currently only produces a
link.

```json
{
  "review_request_id": "rqr_0c63ee97-...",
  "organization_id": "org_efb768a4-...",
  "channel": "whatsapp",
  "to": "+15550101",
  "consent": { "granted": true, "reference": "SAMPLE-CONSENT-1000", "captured_at": "2026-12-09T10:00:00.000Z" },
  "template_id": "tpl_450859fc-...",
  "variables": { "name": "Priya Nair", "company": "Northside Office" },
  "link": "https://app.example.bezos/r/<token>",
  "locale": "en",
  "requested_by": "usr_c028e3ec-..."
}
```

Data leaves the device: phone number or email, display name, company name, the
review token, consent reference. Nothing financial, no review text.

Response — the only thing that may change local status:

```json
{
  "delivery_id": "dlv_...",
  "provider": "twilio",
  "provider_message_id": "SM...",
  "status": "queued",
  "queued_at": "2026-12-09T10:00:04.000Z"
}
```

Local write: one `message_deliveries` row per attempt (`status`, `provider`,
`provider_message_id`, `attempt`, `error`), an audit event, and the request status
moving to `queued`. `sent`, `delivered`, `read` arrive later by webhook.

### 4.2 Campaign execution

```
POST /v1/campaigns/{campaign_id}/send
```

Request carries the campaign id, template id, channel and the resolved audience
after consent filtering:

```json
{
  "campaign_id": "cmp_fad61749-...",
  "template_id": "tpl_450859fc-...",
  "channel": "email",
  "recipients": [
    { "customer_id": "cus_cf6e7008-...", "to": "priya@example.com", "variables": { "name": "Priya Nair", "company": "Northside Office" } }
  ]
}
```

Response returns one entry per recipient with `queued | rejected | suppressed`, plus
a reason for each rejection. The app records it and shows *X of Y queued* — never
*delivered*. The campaign row moves from `draft` to a real status only after this
call succeeds. The existing `completed_manual` status remains for campaigns finished
outside the app.

### 4.3 AI review analysis

```
POST /v1/reviews/{submission_id}/analysis
```

```json
{
  "submission_id": "sub_0e94e8e8-...",
  "organization_id": "org_efb768a4-...",
  "overall_rating": 3,
  "overall_text": "Sample review: food was good, but service could improve.",
  "answers": [{ "question_id": "rq_...", "question": "What could we improve?", "answer": "..." }],
  "entities": [
    { "entity_id": "prd_...", "display_name": "Cheese Pizza", "rating": 5, "text": "..." },
    { "entity_id": "prd_...", "display_name": "White Sauce Pasta", "rating": 2, "text": "..." }
  ],
  "branch_id": "brn_...",
  "customer_id": "cus_cf6e7008-...",
  "language": "en",
  "model_policy": "customer-data-no-training"
}
```

Review text, answers, entity names, branch id, customer id, ratings. We send the
minimum: no invoices, no payment data, no contact details.

Response (async pattern preferred):

```json
{ "job_id": "job_...", "status": "queued", "eta_ms": 4000 }
```

then a webhook or poll returns:

```json
{
  "job_id": "job_...",
  "status": "completed",
  "model": "vendor-model-id",
  "input_hash": "sha256:...",
  "analysis": {
    "sentiment": "mixed",
    "score": 0.62,
    "topics": [{ "name": "service speed", "polarity": "negative", "evidence_span": "service could improve" }],
    "entities": [{ "entity_id": "prd_...", "aspects": [{ "name": "temperature", "polarity": "negative", "evidence_span": "arrived cold" }] }],
    "action_items": [{ "title": "Follow up on cold pasta order", "priority": "high", "suggested_assignee_role": "duty manager", "evidence_submission_ids": ["sub_..."] }]
  }
}
```

Local writes: `review_analysis_jobs` (status, model, timestamps, error),
`review_analyses` + `review_analysis_versions` (immutable versions),
`entity_review_analyses`, `review_topics`, `review_action_items`. Every UI element
rendered from this data must show the model id, the created timestamp and a link to
the source review, and must sit under a clearly labelled "AI analysis" heading —
the spec keeps raw feedback separate from derived analysis.

### 4.4 Review platform ingestion

```
POST /v1/review-platforms/{platform}/import
```

Request: organization, branch mapping, `since` timestamp, page cursor. Response:
normalised reviews with `external_id`, author display name, rating, text, published
at, plus the raw payload reference. Import dedupes on
(`organization_id`, `platform`, `external_id`). Only statuses and ratings the
platform actually reports may be stored. Replies we generate are drafts until a
human approves them.

### 4.5 Lead enrichment and prospecting agents

```
POST /v1/leads/{lead_id}/enrich
POST /v1/prospecting/search
```

Enrichment sends company name, domain, country, industry and the fields the user
typed. It returns proposed values plus a `source` and `confidence` per field. The
app never overwrites a stored field silently — proposals are shown as a diff with a
*Keep* / *Apply* choice.

Prospecting sends only industry, location and firmographic filters, never customer
data. Results become **leads in `new` status with the source recorded**, and outreach
is drafted, not sent. Scraping, proxy rotation and any bypass of a source platform's
terms stay out of scope.

### 4.6 Inbound webhooks

```
POST /api/webhooks/messages     (provider delivery callbacks)
POST /api/webhooks/analysis     (AI job completion)
```

Rules: verify `X-Bezos-Signature` (HMAC-SHA256 over the raw body with
`BEZOS_API_WEBHOOK_SECRET`), reject anything older than 5 minutes, dedupe on the
provider event id, respond 2xx fast and process against the database through the
same service layer the UI uses. A webhook may only advance a status that the current
status permits.

### 4.7 Suite assistant ("agents")

```
POST /v1/assistant/query
```

Request: the user's question plus an explicit scope list (`crm.read`,
`invoicing.read`, `reviews.read`) and a session id. The backend answers from
organization data and returns citations: entity type, entity id, and the field or
review the claim came from. The assistant may propose actions (create a task, draft
a message, draft a quote) but each proposal renders as a reviewable draft that the
user confirms — the same rule already used by campaigns and attachments.

### 4.8 CA Assist — statement parser (inbound, endpoint already built)

CA Assist is the receiving end, so this integration is a *caller*, not a client we write. The
route exists today at `POST /api/ca/statements` and is the only write door the parser backend
will use. The full contract is in [ca-assist.md](./ca-assist.md); what a parser sends:

```
POST /api/ca/statements
x-ca-ingest-token: $BEZOS_CA_INGEST_TOKEN
content-type: application/json
```

```json
{
  "client_id": "clt_0b370598-...",
  "source": "parser",
  "statement": {
    "bank_name": "HDFC Bank",
    "account_number": "50200044771",
    "account_type": "current",
    "ifsc": "HDFC0000078",
    "currency": "INR",
    "file_name": "hdfc-2026-11-statement.csv",
    "period_start": "2026-11-01",
    "period_end": "2026-11-30",
    "opening_balance": "5,00,000.00",
    "closing_balance": "4,83,000.00",
    "parser_name": "statement-parser-service",
    "parser_version": "1.4.2",
    "transactions": [
      {
        "posted_on": "2026-11-03",
        "narration": "UPI CR FABRIC BUYER SURAT",
        "amount": "1,20,000.00",
        "balance": "6,20,000.00",
        "category_hint": "Business income",
        "confidence": 0.8,
        "source_page": 1,
        "source_line": 2,
        "raw_text": "03-11-2026,UPI CR FABRIC BUYER SURAT,120000.00,620000.00"
      }
    ]
  }
}
```

What leaves the device, in the reverse direction (the PDF itself, plus bank name, account
number, period and the client reference). No GSTIN, PAN, or any other client identifier is
needed for a parse. `account_number` is masked to the last four digits before it is stored, and
the stored row never holds the full number.

Response — `200` with what the app actually did, never a promise:

```json
{
  "ok": true,
  "duplicate": false,
  "statement_id": "stm_73f7eb37-...",
  "inserted": 4,
  "skipped_duplicates": 0,
  "validation": { "status": "passed", "statement_is_complete": true, "drift": "0.00", "lines": 4, "failed_checks": [] },
  "categorisation": { "total": 4, "auto": 4, "pending": 0, "transfers": 1, "flagged": 0, "bySource": { "client_rule": 1, "firm_rule": 2, "parser": 1, "manual": 0, "unset": 0 } },
  "review_queue": "/ca/review?clientId=clt_0b370598-..."
}
```

Codes: `400` contract problem (with the first offending field named), `401` no credential,
`403` tenant not reachable by that credential, `404` unknown client or account, `413` over
12 MB, `415` non-JSON (CSV files go through `/ca/upload`), `503` the CA database is not ready.

Auth and idempotency, as implemented in `src/server/ca/api-auth.ts`:

- A machine caller presents `x-ca-ingest-token` (or `Authorization: Bearer`) equal to the
  server-side `BEZOS_CA_INGEST_TOKEN`, compared in constant time. When the variable is unset,
  machine calls do not exist and the routes are session-only — fail closed.
- A shared secret is not allowed to pick a tenant: the caller must name `firm_id` or
  `organization_id`, and the write stays inside that firm.
- Re-posting the same statement is a no-op: `statements` has a unique index on
  (`account_id`, `file_hash`), and a replay returns `duplicate: true` with `inserted: 0`.
- A parser must **not** be able to declare a statement complete. `validation.status` comes from
  the balance checks the app runs, so a parser that reports a closing balance its own lines
  disagree with gets `failed` and a `drift` figure, not a green tick.

If the parse itself should run remotely, add `POST /v1/statement-parses` on the backend (file
reference in, job id out) and have it call the route above on completion. The app-side work is
one job row and a webhook; `ingestStatement()` stays the single write path either way.

### 4.9 CA Assist — Ask AI (outbound model call)

`src/server/ca/services/agent.ts` currently turns a question into a query with a deterministic
intent engine. A hosted model replaces **only** that step; the intent handlers, the SQL
templates and the answer shape stay, because the product's claim is that every figure can be
re-run. The app-side route is `POST /api/ca/ask` and its response carries
`query.sql`, `query.params`, `columns`, `rows`, `headline`, `explanation` and `caveats`.

```
POST /v1/ca/query-plan
```

```json
{
  "firm_id": "frm_6abc6244-...",
  "client_id": "clt_0b370598-...",
  "question": "How much did I spend on rent this financial year?",
  "as_of": "2026-12-09",
  "currency": "INR",
  "confidence_threshold_bps": 8000,
  "chart_of_accounts": ["Rent & premises", "Salaries & staff", "…heads and sub-categories…"],
  "tables": ["transactions", "statements", "categories", "accounts", "rules"]
}
```

Response must be a plan, not a number:

```json
{
  "intent": "category_total",
  "sql": "SELECT c.name AS category, SUM(...) AS total_minor FROM transactions t JOIN categories c ON ... WHERE t.firm_id = @firmId AND t.posted_on BETWEEN @from AND @to",
  "params": { "firmId": "frm_6abc6244-...", "from": "2026-04-01", "to": "2027-03-31", "categoryId": "cat_91f7532c-..." },
  "explanation": "Rent & premises for FY 26-27, transfers excluded.",
  "caveats": ["Lines below the 80% threshold are counted where a human has not reviewed them yet."]
}
```

Rules a hosted planner must satisfy. Today's engine satisfies them by construction — it emits
only its own templates — so this list is the contract to preserve when a model replaces the
`classify()` step, not code that already exists:

1. One read-only `SELECT`. Reject anything containing `;`, a write keyword, or a table outside
   the allow-list, and log the rejection as `unsupported`.
2. Parameterised, and constrained by `firm_id`. The app binds the tenant itself; it never takes
   the tenant from text the model produced.
3. Arithmetic happens in SQLite. The model returns a query, not a total, an average or a count,
   and the rows that come back are the answer.
4. The app applies its own row limit and period bound rather than trusting the model's.
5. Forecasting stays refused. A question about next quarter or a tax "what if" is
   `unsupported` with examples, whatever a model says.

Local writes on every question, model-backed or not: one `agent_queries` row with `question`,
`intent`, `query_sql`, `params_json`, `row_count`, `status`, `provider` and `model`. Today
`provider` is `local-rule-engine` and `model` is null; a hosted call writes the real provider
and model id there. The Ask AI screen prints both, alongside the SQL and the rows — a
model-backed answer is labelled as one, and nothing in the UI lets a generated figure stand
without the query that produced it.

## 5. Where the code plugs in

| Concern | File | Change needed |
| --- | --- | --- |
| HTTP client, retries, timeout | new `src/server/services/integration.ts` | new; no client component may import it |
| Outbound send actions | `src/server/actions/crm.ts` | call the client only when `BEZOS_API_BASE_URL` is set; otherwise keep returning the "nothing was sent" notice |
| Automation external actions | `src/server/services/automation.ts` | replace the `skipped` branch with a real call; keep recording `skipped` when no backend is configured |
| Delivery status display | `src/server/repositories/crm-comms.ts` | read `message_deliveries` instead of assuming local states |
| AI results display | `src/app/(suite)/reviews/insights/page.tsx`, `analytics/page.tsx` | swap the "Not available yet" card for stored analyses, with model + timestamp + evidence links |
| Webhook endpoints | new `src/app/api/webhooks/[source]/route.ts` | signature verification before any database write |
| Sync | new `src/server/services/sync.ts` + migration `006_backend_integration.sql` | remote id columns, sync watermark, conflict state |
| Statement parser entry | `src/app/api/ca/statements/route.ts` | built; the parser backend only needs to call it with `x-ca-ingest-token` |
| Parse job (optional) | new `src/server/ca/services/parse-jobs.ts` | ask a hosted parser to read a file, then let it post back; `ingestStatement()` stays the single write path |
| Ask AI question → query | `src/server/ca/services/agent.ts` (`classify()`) | swap the intent engine for a model call; every answer keeps its SQL, params, rows, provider and model |
| Machine-access display | `src/app/(suite)/ca/settings/page.tsx` | built; reports `BEZOS_CA_INGEST_TOKEN` as configured or not, never its value |

Planned migration `006_backend_integration.sql` adds: `consent_to_message` and
`consent_captured_at` on `contact_profiles`, `external_id`/`platform` on
`review_submissions`, `remote_id`/`sync_state` columns on shared masters, and an
index on `message_deliveries (organization_id, entity_type, entity_id, created_at)`.

## 6. Order of work

1. Consent and preference capture in the local app (no backend needed — do it first,
   because sending without it cannot be undone).
2. `message_deliveries` writes with a mock provider, then a real provider behind a
   feature flag.
3. Campaign send with per-recipient results.
4. Analysis jobs (async, webhook completion), starting read-only.
5. Platform ingestion with dedupe.
6. Sync for multi-device.
7. Assistant last, once the write paths above are boring and reliable.

CA Assist does not wait for that list: its ingest endpoint and its ledger already work, so the
parser service can be built and pointed at a staging install independently. Its order is
(1) parser posts into `/api/ca/statements` for one bank, (2) validation findings drive parser
fixes, (3) a second bank and the review queue, (4) only then a model behind Ask AI.

Each step ships with tests for: consent filtering, idempotency-key replay, provider
error handling, organization-scope rejection, and the UI claim never exceeding the
stored status.

## 7. Definition of done for an integration

- The app is still fully usable with `BEZOS_API_BASE_URL` unset.
- Every status shown in the UI maps to a stored row that a provider or model wrote.
- Every AI statement links back to the review it came from.
- Every outbound message can be traced to a consent record, a template, a recipient
  and a delivery row.
- Pii sent is documented here, in code comments, and in the privacy note.
- Replaying a webhook or retrying a send cannot double-charge, double-send or
  double-write.
- A parsed statement is only "complete" when the app's own balance checks pass, whatever the
  parser claimed about it.
- Every CA figure, on screen or in an export, traces to stored transaction rows and can be
  re-run; an Ask AI answer without its SQL and rows is a bug, not a nicer UI.
