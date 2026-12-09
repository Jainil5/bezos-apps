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
