import Link from "next/link";
import { requireCaContext, scopeId } from "@/server/ca/context";
import {
  getStatement,
  listAccounts,
  listClients,
  listCategories,
  listStatementTransactions,
  listStatements,
} from "@/server/ca/repositories/ledger";
import { statementHealth } from "@/server/ca/services/analytics";
import {
  ingestPayloadAction,
  loadSampleStatementAction,
  revalidateStatementAction,
  uploadStatementAction,
} from "@/server/ca/actions/statements";
import type { ValidationReport } from "@/server/ca/services/validation";
import { CA_PARSER_NAME, CA_PARSER_VERSION } from "@/server/ca/services/parser";
import { caDate, caMoney, caPercent, caTimestamp } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { CaTxTable, CaValidation } from "@/components/ca-ui";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";

/**
 * Statements: where the ledger gets its rows.
 *
 * Three doors, one contract. The parser backend posts JSON to /api/ca/statements; a CSV can
 * be imported here and read into the same contract; the sample loader writes the same shape.
 * Whatever arrives, ingestStatement() validates the printed balances before the statement
 * counts as complete.
 */
export default async function CaStatementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const clientId = query(params, "clientId");
  const wantedValidation = query(params, "validation");
  const openStatementId = scopeId(query(params, "statementId"), "stm");

  const clients = listClients(firm.id);
  const clientNames = new Map(clients.map((row) => [row.id, row.name]));
  const accounts = listAccounts(firm.id);
  const health = statementHealth(firm.id);
  const statements = listStatements(firm.id, { clientId: clientId || null, limit: 60 }).filter(
    (row) => wantedValidation === "" || row.validation_status === wantedValidation,
  );
  const open = openStatementId ? getStatement(firm.id, openStatementId) ?? null : null;
  const openLines = open ? listStatementTransactions(firm.id, open.id) : [];
  const categories = new Map(listCategories(firm.id).map((row) => [row.id, row]));
  const openReport: ValidationReport | null = open?.validation_json
    ? (JSON.parse(open.validation_json) as ValidationReport)
    : null;

  return (
    <div className="stack">
      <PageHeader
        title="Statements"
        description="Parsed bank statements flow into the ledger through one contract, and none of them is trusted until the balances match."
      >
        <Link className="btn btn-ghost" href="/ca/transactions">
          Ledger
        </Link>
        <a className="btn btn-secondary" href="/api/ca/statements">
          Statements API
        </a>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Statements" value={health.total} hint={`last parse ${caTimestamp(health.lastParsedAt)}`} />
        <Stat label="Complete" value={health.passed} hint={`${caPercent(health.completeBps, 0)} of the book`} />
        <Stat label="Balance failures" value={health.failed} hint={health.failed === 0 ? "nothing blocking" : "cannot close yet"} />
        <Stat label="Duplicates flagged" value={health.duplicates} hint="same file, same account" />
      </div>

      <div className="grid grid-2">
        <Card title="Import a bank CSV" description="Header names are matched loosely per bank; rows are read with their printed running balance.">
          {clients.length === 0 ? (
            <EmptyState title="Add a client first" description="Statements are always filed against one client.">
              <Link className="btn btn-primary" href="/ca/clients">
                Go to clients
              </Link>
            </EmptyState>
          ) : (
            <form action={uploadStatementAction} encType="multipart/form-data" className="form-grid">
              <input type="hidden" name="returnTo" value="/ca/upload" />
              <Field label="Client" htmlFor="clientId">
                <select id="clientId" name="clientId" className="select" defaultValue={clientId} required>
                  <option value="">Choose a client…</option>
                  {clients.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Statement file" htmlFor="file" hint="CSV up to 6 MB.">
                <input id="file" name="file" type="file" accept=".csv,text/csv" required />
              </Field>
              <Field label="Bank name" htmlFor="bankName" hint="Used when the file does not say.">
                <input id="bankName" name="bankName" className="input" placeholder="HDFC Bank" />
              </Field>
              <Field label="Account number" htmlFor="accountNumber" hint="Only the last 4 digits are stored.">
                <input id="accountNumber" name="accountNumber" className="input mono" placeholder="50200044719931" />
              </Field>
              <div className="row">
                <SubmitButton>Import</SubmitButton>
                <span className="subtle">Goes through the same ingest path as the parser API.</span>
              </div>
            </form>
          )}
        </Card>

        <Card title="Post a parser payload" description="Exactly the JSON the statement-parser service sends — paste it to try the contract.">
          <form action={ingestPayloadAction} className="stack">
            <input type="hidden" name="returnTo" value="/ca/upload" />
            <div className="row">
              <Field label="Client" htmlFor="payloadClient">
                <select id="payloadClient" name="clientId" className="select" defaultValue={clientId} required>
                  <option value="">Choose a client…</option>
                  {clients.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Account (optional)" htmlFor="accountId">
                <select id="accountId" name="accountId" className="select" defaultValue="">
                  <option value="">Choose from the statement header</option>
                  {accounts.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.bank_name} ****{row.account_masked ?? "—"}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <textarea
              name="payload"
              className="input mono"
              rows={9}
              required
              placeholder={'{"bank_name":"HDFC Bank","period_start":"2026-04-01", ...}'}
            />
            <div className="row">
              <SubmitButton>Ingest payload</SubmitButton>
              <span className="subtle">
                Invalid JSON or a missing field is rejected with the reason, not half-written.
              </span>
            </div>
          </form>
        </Card>
      </div>

      <Card
        title="Demo statement"
        description="Five lines with a running balance that adds up, sourced honestly as a sample rather than claimed as a parse."
      >
        <form action={loadSampleStatementAction} className="row">
          <input type="hidden" name="returnTo" value="/ca/upload" />
          <Field label="Client" htmlFor="sampleClient">
            <select id="sampleClient" name="clientId" className="select" defaultValue={clientId} required>
              <option value="">Choose a client…</option>
              {clients.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Month" htmlFor="month">
            <input id="month" name="month" className="input" defaultValue="2026-04" style={{ maxWidth: 130 }} />
          </Field>
          <Field label="Opening balance" htmlFor="openingBalance">
            <input id="openingBalance" name="openingBalance" className="input" placeholder="250000" style={{ maxWidth: 150 }} />
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <SubmitButton className="btn btn-secondary">Load sample</SubmitButton>
          </div>
        </form>
      </Card>

      <Card
        title={`Filed statements (${statements.length})`}
        actions={
          <div className="row">
            <Link className={`btn btn-sm ${wantedValidation === "" ? "btn-secondary" : "btn-ghost"}`} href="/ca/upload">
              All
            </Link>
            <Link
              className={`btn btn-sm ${wantedValidation === "failed" ? "btn-secondary" : "btn-ghost"}`}
              href="/ca/upload?validation=failed"
            >
              Failed only
            </Link>
          </div>
        }
      >
        {statements.length === 0 ? (
          <EmptyState
            title={wantedValidation ? "No statements with that validation status" : "Nothing ingested yet"}
            description="Upload a CSV above, or have the parser backend POST to /api/ca/statements."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Client</th>
                  <th>Period</th>
                  <th className="num">Lines</th>
                  <th className="num">Closing</th>
                  <th>Validation</th>
                  <th>Parser</th>
                  <th>Received</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {statements.map((statement) => (
                  <tr key={statement.id}>
                    <td>
                      <Link href={`/ca/upload?statementId=${statement.id}`}>{statement.file_name}</Link>
                      <div className="subtle">
                        {statement.account_id
                          ? `${accounts.find((account) => account.id === statement.account_id)?.bank_name ?? "account"} ****${
                              accounts.find((account) => account.id === statement.account_id)?.account_masked ?? "—"
                            }`
                          : "no account"}
                      </div>
                    </td>
                    <td>
                      <Link href={`/ca/clients/${statement.client_id}`}>{clientNames.get(statement.client_id) ?? "—"}</Link>
                    </td>
                    <td className="nowrap">
                      {caDate(statement.period_start)} – {caDate(statement.period_end)}
                    </td>
                    <td className="num">{statement.transaction_count}</td>
                    <td className="num">{caMoney(statement.closing_balance_minor, firm.currency)}</td>
                    <td>
                      <Badge
                        tone={
                          statement.validation_status === "passed"
                            ? "success"
                            : statement.validation_status === "failed"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {statement.validation_status.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="subtle">
                      {statement.source}
                      {statement.parser_name ? ` · ${statement.parser_name}` : ""}
                    </td>
                    <td className="subtle">{caTimestamp(statement.created_at)}</td>
                    <td>
                      <form action={revalidateStatementAction} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="statementId" value={statement.id} />
                        <input type="hidden" name="returnTo" value="/ca/upload" />
                        <button type="submit" className="btn btn-ghost btn-sm">
                          Re-check
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {open && openReport ? (
        <Card
          title={`${open.file_name} · balance check`}
          description="Every figure below is the validator's own output, stored with the statement."
          actions={
            <Link className="btn btn-ghost btn-sm" href={`/ca/transactions?statementId=${open.id}`}>
              Open in ledger
            </Link>
          }
        >
          <CaValidation report={openReport} />
          <CaTxTable
            rows={openLines.slice(0, 25)}
            currency={firm.currency}
            categories={categories}
            thresholdBps={firm.confidence_threshold_bps}
            emptyLabel="This statement has no stored lines."
          />
        </Card>
      ) : null}

      <Card title="What the parser backend sends">
        <pre className="sql">{`POST /api/ca/statements
content-type: application/json
x-ca-ingest-token: $BEZOS_CA_INGEST_TOKEN      # plus firm_id or organization_id

{
  "client_id": "clt_...",
  "account_id": "acc_...",            // optional: the statement header can choose it
  "statement": {
    "bank_name": "HDFC Bank",
    "account_number": "50200044719931",   // masked to the last 4 digits on arrival
    "currency": "INR",
    "period_start": "2026-04-01",
    "period_end": "2026-04-30",
    "opening_balance": "9,90,000.00",
    "closing_balance": "8,73,550.00",
    "parser_name": "${CA_PARSER_NAME}",
    "parser_version": "${CA_PARSER_VERSION}",
    "transactions": [
      {
        "posted_on": "2026-04-11",
        "narration": "UPI/SWIGGY/PAY UPI-SWIGGY",
        "amount": "-1,450.00",
        "balance": "9,88,550.00",
        "direction": "debit",
        "source_page": 1,
        "source_line": 4
      }
    ]
  }
}

Answer: 201 with { statement_id, inserted, validation.status, categorisation }
Non-negotiable fields: posted_on, one of amount / debit+credit, narration, and the
printed balance — that is what makes the ledger re-checkable.`}</pre>
      </Card>
    </div>
  );
}
