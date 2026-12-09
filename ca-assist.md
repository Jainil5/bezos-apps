# CA Assist

The fourth app in the suite: a ledger tool for a chartered accountant's practice. A client
sends a bank statement PDF, something reads it, and CA Assist holds the resulting
transactions in one place so the books, the review queue and the analytics all come from the
same classified lines.

It ships as its own product with its own database, and it is reached from the same login:

- **Invoicer, CRM and Reviews AI** on `local/data/bezos.sqlite`
- **CA Assist** on `local/data/ca-assist.sqlite`

The single link between the two files is `firms.external_organization_id`, which stores the
suite workspace that opened the app. That is what lets a demo have one sign-in while the
hosted product keeps its own user table and its own tenant boundary.

## What this app does, and what the parser backend does

CA Assist does **not** read PDFs. A separate statement-parser service does that and posts the
result into `POST /api/ca/statements`. Assuming that backend has done its work is the whole
premise of this build, so the app never claims to have parsed anything:

- `src/server/ca/services/parser.ts` is the **contract**, not a PDF reader. It validates the
  shape the parser sends — bank, masked account, period, opening/closing balance, and lines
  with narration, amount, running balance, page and line number.
- Three things write through that one contract: the HTTP API (the future parser backend), the
  CSV importer on `/ca/upload`, and the demo seeder. A row in the ledger got there the same
  way a production row will.
- Amounts arrive in whatever the bank printed — `1,23,456.00`, `-500`, `500 Dr`, `(500)`,
  `₹500.00` — and `parseBankAmountToMinor` is the only place that reads them. Everything after
  that point is integer paise.

The second external piece is the AI/agent API behind Ask AI. In this build the
question → query step is a deterministic intent engine; no model is called and the screen says
so. See [api-setup.md](./api-setup.md) for both integration points.

## The five rules the product rests on

These are the reason a CA would trust the output. Each one is enforced in code and visible in
the UI.

1. **A statement is not complete until its balances agree.** `validateStatement` compares the
   printed closing balance against opening + credits − debits, and walks every printed running
   balance to make sure each one follows from the last. That chain is the only evidence that
   the parser did not silently drop a line. A failed check is not a warning — the statement
   stays out of the "ready to report" set and the reports page says why
   (`src/server/ca/services/validation.ts`).
2. **The AI picks only from the firm's chart of accounts.** Twenty-two heads and their
   sub-categories, seeded per firm (`CA_CHART_OF_ACCOUNTS` in
   `src/server/ca/services/firm.ts`). Nothing in the codebase can write a category that is not
   one of those rows, so "AI sorted my books" is always verifiable against a fixed list.
3. **Precedence is client rule → firm rule → parser hint → nothing.** Same function, same
   order, every time (`planCategorisation` in `src/server/ca/services/categorize.ts`). Which
   rule fired is stored on the row, and the transactions page shows it, because "who decided
   this" is the first question a CA asks. Patterns match whole phrases, so the `RENT` rule
   fires on `OFFICE RENT AUTO DEBIT POWAI` and not on `HDFC CURRENT A/C`.
4. **Below the firm's confidence threshold, a human decides.** The default bar is 80%. A line
   classified with less confidence lands in the review queue with its suggested head already
   filled in, and every decision is recorded in `review_actions` with the before/after values
   and the note. Two ways to make the queue shorter: correct a line and *save the pattern*
   (a new client-scoped rule), or fix the statement and re-run the rules.
   A human-reviewed row is never overwritten by a later rule run.
5. **Own-account movements are not income or expense.** Transfers are flagged `is_transfer`
   and excluded from every total, with the excluded figure printed on the overview so nobody
   reads a ₹3,00,000 internal transfer as revenue.

Plus two guardrails that apply everywhere: **no total without a source line** (every number on
every page is an aggregate over stored rows, and each row keeps its statement, page and line
number), and **no number from a model** — Ask AI translates a question into one parameterised
SQL statement, SQLite does the arithmetic, and the answer ships with that SQL, its parameters
and the rows it returned. An answer nobody can re-run is not an answer.

## Pages

| Route | What it is for |
| --- | --- |
| `/ca` | Practice overview: money in/out for the year to date, statements awaiting a check, the review queue, which clients are behind |
| `/ca/clients` | The client book, with lines, uncategorised value and statement coverage per client |
| `/ca/clients/[id]` | One client: accounts, statements, flows, category mix, the note the CA keeps |
| `/ca/upload` | Statement ingest — CSV upload, pasted parser payload, or a sample statement; validation results shown per statement |
| `/ca/transactions` | The ledger itself: filters, page/line evidence on each row, CSV export |
| `/ca/review` | The queue — anything under the threshold or flagged, with the decision controls |
| `/ca/categories` | The chart of accounts and the rule book, including what the heads actually carry and which rules never fired |
| `/ca/analyze` | Cashflow by month, expense and income heads, merchants, per-account flows, largest lines |
| `/ca/ask` | Ask AI: the question, the SQL, the rows, the caveats, and the log of what was asked |
| `/ca/reports` | A per-client financial-year report, print-ready, with the completeness gate |
| `/ca/settings` | Firm name, time zone, confidence threshold, retention; machine access; where the data lives |

## Data model

Eleven tables in `src/server/db/migrations-ca/001_ca_assist.sql`:

| Table | Rows |
| --- | --- |
| `firms` | the CA practice — currency, time zone, confidence threshold, retention days |
| `firm_users` | who may act inside a firm, mapped to the suite user locally |
| `clients` | the businesses whose books are being kept |
| `accounts` | one bank account per client; **stores only the last 4 digits** |
| `categories` | the chart of accounts, heads and sub-categories, retire-able rather than deleted |
| `statements` | one parsed statement: period, printed balances, source, validation status and report |
| `transactions` | the ledger lines: date, narration, reference, both sides, running balance, direction, category, confidence, review status, page/line evidence |
| `rules` | narration patterns → categories, scoped to a client or the firm, with hit counts |
| `review_actions` | every human decision, with the values before and after |
| `agent_queries` | every Ask AI question, its SQL, parameters, row count and status |
| `audit_events` | firm-scoped trail of what changed |

Conventions, identical to the rest of the suite: money is integer minor units (paise) with a
currency code, confidence is basis points (`8500` = 85%), timestamps are UTC and rendered in
the firm's time zone (`Asia/Kolkata`), and the accounting frame is the Indian financial year
(April–March). Amounts display with lakh/crore grouping via `en-IN`
(`src/lib/ca-display.ts`).

## Isolation and privacy

- Every repository query takes `firmId` as its first argument and filters on it; the service
  layer never accepts a query it cannot scope. Tests assert that a second firm reads nothing
  from the first.
- Full account numbers are not stored. `maskAccountNumber` runs before the insert, and the API
  and UI only ever show `****4771`.
- Retention is a firm setting, and `agent_queries` keeps the question with its SQL rather than
  a natural-language summary of a customer's finances.
- This is built for India: GSTIN and PAN are validated in the shape returns expect, and the
  handling follows the DPDP Act 2023 framing — the firm is a data fiduciary for its clients'
  financial data, so the demo dataset is synthetic and labelled as such.

## Demo ledger

```bash
npm run seed:demo     # the suite workspace and sign-in
npm run seed:ca       # the CA Assist ledger
```

`scripts/seed-ca.ts` creates four clients (three with data, one still onboarding), five bank
accounts, 39 statements and 467 transactions spanning August 2025 to November 2026 — a closed
financial year and the current one. Every statement goes through `ingestStatement`, and every
review decision through `applyCorrection`, so the seeded state is reachable by ordinary use.

What it is designed to show:

- **328 lines auto-classified, 129 waiting for a human, 7 flagged** — the threshold doing its
  job rather than a fake 100% accuracy claim
- **one statement that fails validation** (Kavya Textiles, February 2026: ₹18,500 of printed
  closing balance with no line behind it) so the completeness gate is on screen
- **39 own-account transfer lines** — ₹36,15,000 out and ₹12,20,000 in — excluded from every
  income and expense total
- **a learned client rule** ("FABRICS") with a hit count, from one review decision
- **a flagged ₹2,50,000 quarterly rent** that was reviewed and approved against the agreement
- **nine Ask AI questions in the log**, including one the engine refuses to answer because it
  asks about the future

Sign in as `alex@brewcafe.example` / `brewcafe-demo` and open **CA Assist** from the suite
navigation.

Scripts: `npm run db:migrate:ca`, `npm run db:reset:ca -- --yes`, `npm run seed:ca`. The CA
database path can be overridden with `BEZOS_CA_DB_PATH`, or it follows `BEZOS_DATA_DIR`.

## Tests

`tests/ca-assist.test.ts` — 33 tests covering firm provisioning and chart seeding, the parser
contract (mixed amount formats, grouped digits split across CSV cells, comma-in-amount
recovery), validation (clean, dropped line, split balance, out-of-period, zero amount, the
"no running balances captured" warning), double-ingest idempotency, rule precedence, whole-phrase
rule matching, the threshold and the review queue, parser hints that name a real head versus one
that does not, transfers, corrections and learned rules, CSV export, tenant isolation, the Ask AI
engine (including the refusal to forecast) and the date-range parser.
`tests/ux.test.tsx` additionally renders every CA page empty-state.

## Deliberately not included

- No PDF parsing, and no claim that any happened. The parser service is an external dependency.
- No model call. Ask AI's intent engine is local and deterministic, and the screen says which.
- No bank feeds, no account aggregator, no consent artefacts.
- No GSTR-1/3B filing output. The reports are management reports; a filing engine is separate
  work against a different spec.
