# Bezos Business Suite

A local-first, desktop-style business suite with **one login**, **two SQLite databases** and **four apps**:

- **Invoicer** — quotations, invoices, payments, tax settings, reports and CSV export.
- **CRM** — contacts and companies, leads and deals, tasks and activities, inbox records, templates and campaign drafts, local automations.
- **Reviews AI** — review requests with shareable local links, a public review page with no customer login, a review inbox, product/customer intelligence and analytics.
- **CA Assist** — a chartered accountant's ledger: parsed bank statements from many banks in one shape, a fixed chart of accounts, rule-based categorisation with a confidence threshold and a review queue, transfers excluded, cashflow analytics, Ask AI over SQL, per-client financial-year reports. Its own database and its own tenancy (`firms` → `clients` → `accounts` → `transactions`). See [ca-assist.md](./ca-assist.md).

Nothing in this app talks to a payment gateway, an email/SMS/WhatsApp provider, a statement parser or an AI service. Where a capability is not built yet, the UI says so instead of pretending.

## Requirements

- Node.js 20 or newer (developed on Node 22)
- npm
- A C++ toolchain for `better-sqlite3` (prebuilt binaries cover most platforms)

## Setup

```bash
npm install
npm run db:migrate     # creates local/data/bezos.sqlite and applies every migration
npm run dev            # http://localhost:3000
```

Open <http://localhost:3000>. On a brand-new database the sign-in page offers **Create the local account**; that first account is the only one that can be created without an existing session. After signing in you land on **Set up your business** (name, country, currency, time zone), then on the suite dashboard.

For a production-style run:

```bash
npm run build
npm run start
```

### Serving it for a demo or a preview link

```bash
npm run build
npm run serve            # node server.js — 0.0.0.0:3100 unless PORT/HOST say otherwise
```

`npm run serve` starts the built app through `server.js`, which pins the three things
that decide whether a URL handed to someone else actually loads:

- it binds **every interface** (`0.0.0.0`), so a proxy or another machine can connect — a
  loopback-only listener looks open locally and answers nothing to the visitor;
- it listens on **one known port**, taken from `PORT`, so the link matches the listener;
- it adds **no framing headers**, and nothing else in the app does either, so the page can
  render inside an embedded preview.

Serve the build rather than `next dev` for a demo: there is no compile-on-first-request
stall, and `next dev` would additionally need `BEZOS_ALLOWED_DEV_ORIGINS` naming the proxy
hostname before it serves its own assets there.

### Environment variables (all optional)

| Variable | Default | Purpose |
| --- | --- | --- |
| `BEZOS_DB_PATH` | `local/data/bezos.sqlite` | Full path to the suite SQLite file |
| `BEZOS_DATA_DIR` | `local/data` | Directory used when a `*_DB_PATH` is not set |
| `BEZOS_FILES_DIR` | `local/files` | Directory for local file storage |
| `BEZOS_CA_DB_PATH` | `local/data/ca-assist.sqlite` | Full path to the CA Assist ledger database |
| `BEZOS_CA_INGEST_TOKEN` | unset | Shared secret a statement parser must present to `POST /api/ca/statements`; when unset, that endpoint accepts only a signed-in session |
| `PORT` / `HOST` | `3100` / `0.0.0.0` | Used by `server.js` (`npm run serve`) — the address the app listens on |
| `BEZOS_ALLOWED_DEV_ORIGINS` | unset | Extra hostnames allowed to request `next dev` assets, e.g. a preview proxy or tunnel host. Comma-separated, hostname only (no scheme, no port); `*` is one label, `**` one or more |

The `local/` directory holds runtime data and is git-ignored. Back it up to back up the workspace. Two separate database files are used on purpose — see [Migrations](#migrations).

## Migrations

The suite schema lives in `src/server/db/migrations/*.sql` and the CA Assist schema lives in `src/server/db/migrations-ca/*.sql`. Each set is applied in filename order into its own database file:

| File | Contents |
| --- | --- |
| `001_foundation.sql` | users, sessions, organizations, branches, customers, products/services, audit events, app settings |
| `002_invoicer.sql` | tax rates, quotations, invoices, line items, payments, status history |
| `003_crm.sql` | companies, leads, pipelines and stages, deals, tasks, activities, conversations, templates, campaigns, automations |
| `004_reviews.sql` | review forms and questions, review requests, link tokens, submissions, item reviews, answers, complaints, notes, analysis tables |
| `005_crm_completion.sql` | `leads.company_id`, conversation tag links, attachments |
| `migrations-ca/001_ca_assist.sql` | firms, users, clients, bank accounts, statements, transactions, categories, rules, review actions, Ask AI queries |

Applied versions are recorded in a `schema_migrations` table inside each database, each file runs inside its own transaction, and re-running is a no-op.

```bash
npm run db:migrate                 # apply anything pending (suite database)
npm run db:reset -- --yes          # delete the suite database and re-apply every migration
npm run db:migrate:ca              # apply anything pending (CA Assist database)
npm run db:reset:ca -- --yes       # delete the CA Assist database and re-apply every migration
```

Both apps also apply pending migrations when they first open their database, so a fresh clone works with `npm run dev` alone. The migrate scripts exist so you can run them explicitly (for example in a script or before a backup).

To add a migration, create the next numbered `.sql` file in the right directory — never edit an applied one.

## Sample dataset

### Brew Cafe (Invoicer, CRM, Reviews AI)

```bash
npm run db:reset -- --yes
npm run seed:demo
```

This loads **"Brew Cafe (Sample Data)"** — a small, clearly labelled demo workspace. Every record it creates is sample content, and `npm run db:reset -- --yes` removes all of it.

The script prints the sign-in details and live review links:

- sign in as `alex@brewcafe.example` / `brewcafe-demo`
- three **open** review links you can submit from a phone without signing in
- already answered, expired and cancelled links, so you can see how each state behaves

The seed builds a full pitch workspace rather than a skeleton: 8 customers with
owners, lifecycle stages, sources, tags and attachments; 3 companies with linked
contacts, leads and deals; 5 leads across every status (one converted into a customer
and a won deal); 5 deals spread over the pipeline including a lost one with a reason
and line items; tasks that are overdue, due today, upcoming and completed; 3
conversations with messages, an internal note and tags; 2 message templates and 2
campaign drafts with an audience and rendered previews; quotations in draft, accepted
and rejected states; 11 invoices over four months with paid, partially paid, overdue,
cancelled and draft records, including one voided payment kept for the audit trail;
and 11 review submissions covering two branches, per-item ratings and complaints in
open, in-progress and resolved states.

Four automation rules fire while seeding, so the automations page shows real
execution history: local actions recorded as `success` and the WhatsApp/webhook
actions recorded as `skipped`, never as sent.

`npm run seed:demo` refuses to run when a local account already exists, so it can
never overwrite real data. Review links are printed against
`http://localhost:3000`; set `BEZOS_DEMO_BASE_URL` if you serve the app on another
port or host (`BEZOS_DEMO_BASE_URL=http://localhost:3100 npm run seed:demo`).

### CA Assist demo ledger

```bash
npm run seed:demo   # for the shared sign-in and workspace
npm run seed:ca
```

This fills the CA database with a firm and four clients you can actually walk
through: **Sunrise Interiors LLP** (22 statements, HDFC current + ICICI savings, Aug 2025 –
Nov 2026), **Blueground Cafe Pvt Ltd** (12 statements, HDFC + Axis), **Kavya Textiles**
(5 Kotak statements, one of which fails its balance check on purpose) and **Meera Wellness
Studio** (inactive, no ledger, so the empty states are visible too).

Totals the seeder prints: 39 statements (38 balance-checked, 1 open error), 467 transaction
lines classified 328 auto / 129 needs review / 7 flagged / 3 reviewed by a human, 67
categorisation rules including one learned from a correction, and 9 Ask AI questions
recorded with their SQL and returned rows. 39 lines are marked as self-transfers — ₹36,15,000
out and ₹12,20,000 in — and none of them count as income or expense.

The seeder never writes ledger rows by hand: every statement goes through the same
`ingestStatement()` contract `POST /api/ca/statements` accepts, and every review decision
through `applyCorrection()`. Narrations are synthetic and each statement is labelled with
the fixture parser so demo rows can't be mistaken for real uploads. `npm run seed:ca` stops
if the firm already has clients; `npm run db:reset:ca -- --yes` starts the ledger over.

## Connecting a backend later

See [api-setup.md](./api-setup.md) for the planned integration surface: which routes
we intend to add, exactly which fields leave the device on each call, what the
provider is allowed to change locally, which tables receive the results, and the
truthfulness rules that must survive the connection (no `sent` without a provider
report, no AI output without a stored analysis job). For CA Assist specifically — the
inbound statement-parser contract and the outbound Ask AI model call — read
[ca-assist.md](./ca-assist.md) alongside §4.8 and §4.9 of that document.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build and server |
| `npm run serve` | Serve the built app from `server.js` on `HOST:PORT` (default `0.0.0.0:3100`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | All test suites (vitest) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run db:migrate` | Apply pending suite migrations |
| `npm run db:reset -- --yes` | Delete the suite database and re-migrate |
| `npm run seed:demo` | Load the Brew Cafe sample dataset |
| `npm run db:migrate:ca` | Apply pending CA Assist migrations |
| `npm run db:reset:ca -- --yes` | Delete the CA Assist database and re-migrate |
| `npm run seed:ca` | Load the CA Assist demo ledger (needs `seed:demo` first) |

## Tests

```bash
npm test
```

| Suite | Covers |
| --- | --- |
| `tests/foundation.test.ts` | migrations from empty and re-run, password hashing, first-user registration and sessions, organization scoping, foreign keys, customer reuse across apps |
| `tests/invoicer.test.ts` | document arithmetic (discounts, tax, totals), money and minor units, partial/full payments and voiding, overdue derivation, quotation-to-invoice conversion, sequential numbering and duplicate prevention |
| `tests/crm.test.ts` | lead conversion, deal stage transitions and history, deal/customer links, task due dates and completion, duplicate customer warnings, CSV import validation |
| `tests/reviews.test.ts` | token hashing and validation, expired/revoked links, one submission per request, overall vs per-item reviews, required/optional questions, rating range, organization and customer linkage |
| `tests/phase2.test.ts` | company links and company detail, ownership validation across organizations, contact list sort/pagination/filters, lead patching, deal owner and close-date filters, conversation tags, campaign audience and template rendering, local attachments, cross-app search, derived notifications, overdue/today/upcoming task views |
| `tests/ux.test.tsx` | empty states, loading and error states, form validation, the responsive review flow, keyboard accessibility |
| `tests/ca-assist.test.ts` | firm provisioning and the seeded chart of accounts, the parser contract (every amount and date convention, CSV export, malformed payloads), statement ingest and balance validation (missing line, broken running balance, out-of-period date, duplicate upload, another firm's account), rule precedence client → firm → parser hint, confidence threshold and review queue, transfers excluded, learned rules and audit trail, analytics and missing months, Ask AI (SQL-backed answers, logged queries, refusal instead of guessing, per-client and per-firm scoping, period and merchant questions), ledger export, masked account numbers |

Suite tests run against a migrated in-memory SQLite database and CA tests against an
in-memory CA database, so neither touches `local/`.

## Architecture

```
src/app/                 routes and pages (Server Components + Server Actions)
src/app/(suite)/ca/      CA Assist pages (dashboard, clients, upload, transactions, review,
                         categories, analyze, ask, reports, settings)
src/app/api/ca/          CA machine boundaries: /statements (parser writes), /ask (agent reads),
                         /ledger (filtered CSV export)
src/components/          shared UI and the few client components
src/server/actions/      "use server" entry points: parse form data, call services, redirect
src/server/services/     business rules, validation, transactions, audit events
src/server/repositories/ typed SQL access, always scoped by organization_id
src/server/ca/           CA Assist: connection, api-auth, context, actions, repositories, services
src/server/db/           connection, ids, migration runner, migrations/ and migrations-ca/
src/domain/              document math (single source of truth for totals)
src/lib/                 money, dates, quantities, feedback, review statistics, CA display
scripts/                 migrate, reset, sample datasets (suite and CA ledger)
tests/                   vitest suites
```

Rules the code follows:

- **No SQL in the UI.** Pages and actions call services; services call repositories.
- **Organization scoping.** Every repository query filters by `organization_id`, and foreign keys are enforced (`PRAGMA foreign_keys = ON`).
- **One database per product.** CA Assist never reads the suite database and the suite never reads the CA database. `src/server/ca/connection.ts` owns the CA file, and the only cross-reference is `firms.external_organization_id`, which lets a local install reuse one sign-in. Every CA function takes `firmId` first, so a missing filter fails loudly rather than leaking another firm's ledger.
- **Money is integer minor units** with a currency code. Tax rates and percentage discounts are basis points; quantities are integer thousandths. Rounding is half-up, and a document-level discount is allocated across lines before tax, with the last line absorbing the remainder. CA confidences are basis points too, so the review threshold is a stored number and not a float in code.
- **Timestamps are stored in UTC** and rendered in the organization's time zone.
- **Status history is auditable.** Invoice, quotation and deal status changes are recorded with who and when; overdue is derived from the due date, never stored stale.
- **Shared masters.** Customers and products/services are created once and reused by invoices, deals and review requests.
- **Truthful states.** Review links store only a token hash. Automations that would need an external provider are recorded as `skipped`. The AI analysis tables exist but are never filled with invented results, and averages below five responses show "Not enough data". In CA Assist a statement is only "complete" when the line-by-line balance re-adds to the printed closing balance; Ask AI shows the SQL it ran and the rows it returned; a forecast is refused rather than estimated; and the parser source on every row says which parser produced it.
- **Ownership stays inside the organization.** Lead, deal, task and conversation owners, and contact profile owners, must be members of the same organization; a form cannot point at another business's user or company.

## Cross-app features

- **Search** (`/search`, and the search box in the top bar) looks across contacts, companies, products/services, invoices, quotations, deals, leads, tasks, conversations and review requests — always scoped to the signed-in organization.
- **Notifications** (`/notifications`, with a count in the top bar) are derived from stored records every time they are read: overdue invoices, overdue and due-today tasks, open complaints and unanswered review requests. Nothing is queued, emailed or pushed.
- **Attachments** are written to the local files directory (`BEZOS_FILES_DIR`, default `local/files`) and referenced from the `attachments` table. Contact and company records show an attachments card (up to 5 MB per file), downloads go through `/api/attachments/[id]`, which requires a session, and the service accepts the same attachments for leads, deals, tasks and conversations.
- **Campaigns** stay drafts: a campaign has a planned audience and a message preview rendered from the stored template (`{{name}}`, `{{email}}`, `{{phone}}`, `{{company}}`). Adding a recipient never sends anything.

## What is deliberately not included

Marked "Coming later" in the UI, and not simulated:

- hosted multi-tenant deployment, cloud sync, and multi-user roles
- email, SMS and WhatsApp delivery; Google/Facebook review ingestion
- payment gateways
- AI review analysis and AI-generated business claims
- lead scraping and autonomous agents that change records
- PDF statement parsing and the parser service itself — `/api/ca/statements` is built and documented in [api-setup.md](./api-setup.md) §4.8, and the upload page accepts a CSV export or a posted JSON payload instead of pretending to read a PDF
- any model call: Ask AI is a deterministic query planner over the ledger with the outbound contract written down (§4.9) but not wired to a provider
- GST return filing, TDS, payroll and anything else a CA does outside this ledger

## Notes

- Authentication is a local sign-in (scrypt password hashing, hashed session tokens in an HTTP-only cookie). It exists so a local install has a real login; replace `AuthService` in `src/server/services/auth.ts` before exposing the app to a network.
- Invoice printing uses the browser's print dialog from the invoice print view.
