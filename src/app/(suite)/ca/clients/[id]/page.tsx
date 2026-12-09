import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCaContext, scopeId } from "@/server/ca/context";
import {
  getClient,
  listAccounts,
  listCategories,
  listStatements,
  listTransactions,
} from "@/server/ca/repositories/ledger";
import {
  accountFlows,
  categoryBreakdown,
  flowSummary,
  reviewStats,
  statementCoverage,
} from "@/server/ca/services/analytics";
import { ACCOUNT_TYPES, CLIENT_ENTITY_TYPES, CLIENT_STATUSES } from "@/server/ca/services/clients";
import { saveAccountAction, saveClientAction } from "@/server/ca/actions/clients";
import { revalidateStatementAction } from "@/server/ca/actions/statements";
import { caDate, caMoney, caMonthLabel, caPercent, caTimestamp } from "@/lib/ca-display";
import type { ValidationReport } from "@/server/ca/services/validation";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { CaTxTable, CaValidation } from "@/components/ca-ui";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";

/**
 * One client's books: accounts (masked numbers only), the statements filed against them,
 * the months still missing, and the balance verdict for whichever statement is selected.
 */
export default async function CaClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { firm } = await requireCaContext();
  const { id } = await params;
  const queryParams = await searchParams;
  const { notice, error } = feedback(queryParams);
  const requestedStatement = scopeId(query(queryParams, "statementId"), "stm");

  const client = getClient(firm.id, id);
  if (!client) notFound();

  const accounts = listAccounts(firm.id, client.id);
  const statements = listStatements(firm.id, { clientId: client.id });
  const selected = statements.find((row) => row.id === requestedStatement) ?? null;
  const coverage = statementCoverage(firm.id, client.id);
  const flows = flowSummary(firm.id, { clientId: client.id });
  const stats = reviewStats(firm.id, { clientId: client.id });
  const expenses = categoryBreakdown(firm.id, "expense", { clientId: client.id }, 5);
  const income = categoryBreakdown(firm.id, "income", { clientId: client.id }, 5);
  const accountRows = accountFlows(firm.id, { clientId: client.id });
  const accountById = new Map(accountRows.map((row) => [row.accountId, row]));
  const categories = new Map(listCategories(firm.id).map((row) => [row.id, row]));
  const recent = listTransactions(firm.id, { clientId: client.id, limit: 12 });
  const report: ValidationReport | null = selected?.validation_json
    ? (JSON.parse(selected.validation_json) as ValidationReport)
    : null;
  const missing = coverage.filter((month) => month.missing);

  return (
    <div className="stack">
      <PageHeader
        title={client.name}
        description={`${client.entity_type} · ${client.gstin ?? "no GSTIN"} · ${client.pan ?? "no PAN"}${
          client.business_description ? ` · ${client.business_description}` : ""
        }`}
      >
        <Link className="btn btn-ghost" href={`/ca/analyze?clientId=${client.id}`}>
          Analytics
        </Link>
        <Link className="btn btn-ghost" href={`/ca/ask?clientId=${client.id}`}>
          Ask AI
        </Link>
        <a className="btn btn-secondary" href={`/api/ca/ledger?clientId=${client.id}`}>
          Export ledger CSV
        </a>
        <Link className="btn btn-primary" href={`/ca/upload?clientId=${client.id}`}>
          Ingest statement
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Lines" value={flows.lineCount} hint={`${caDate(flows.firstOn)} → ${caDate(flows.lastOn)}`} />
        <Stat label="Income" value={caMoney(flows.incomeMinor, firm.currency)} hint="transfers excluded" />
        <Stat label="Expense" value={caMoney(flows.expenseMinor, firm.currency)} />
        <Stat
          label="Awaiting review"
          value={stats.pending + stats.flagged}
          hint={`${caPercent(stats.automatedBps, 0)} closed without a person`}
        />
      </div>

      <Card
        title={`Bank accounts (${accounts.length})`}
        description="Full account numbers are never stored — the ledger keeps a masked value and the bank name."
      >
        {accounts.length === 0 ? (
          <EmptyState
            title="No accounts recorded"
            description="Add one below, or ingest a statement and the account will be created from its header."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Bank</th>
                  <th>Number</th>
                  <th>Type</th>
                  <th>IFSC</th>
                  <th className="num">Lines</th>
                  <th className="num">Income</th>
                  <th className="num">Expense</th>
                  <th className="num">Transfers</th>
                  <th>Last on</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const flow = accountById.get(account.id);
                  return (
                    <tr key={account.id}>
                      <td>
                        <Link href={`/ca/transactions?accountId=${account.id}`}>{account.bank_name}</Link>
                        {account.notes ? <div className="subtle">{account.notes}</div> : null}
                      </td>
                      <td className="mono">****{account.account_masked ?? "—"}</td>
                      <td className="subtle">{account.account_type}</td>
                      <td className="mono">{account.ifsc ?? "—"}</td>
                      <td className="num">{flow?.lineCount ?? 0}</td>
                      <td className="num">{caMoney(flow?.incomeMinor ?? 0, firm.currency)}</td>
                      <td className="num">{caMoney(flow?.expenseMinor ?? 0, firm.currency)}</td>
                      <td className="num">{caMoney(flow?.transferMinor ?? 0, firm.currency)}</td>
                      <td className="subtle">{caDate(flow?.lastOn)}</td>
                      <td>
                        <Badge tone={account.status === "active" ? "success" : "muted"}>{account.status}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <details>
          <summary className="muted">Add or edit an account</summary>
          <form action={saveAccountAction} className="form-grid">
            <input type="hidden" name="clientId" value={client.id} />
            <input type="hidden" name="returnTo" value={`/ca/clients/${client.id}`} />
            <Field label="Bank name" htmlFor="bankName">
              <input id="bankName" name="bankName" className="input" required placeholder="HDFC Bank" />
            </Field>
            <Field label="Account number" htmlFor="accountNumber" hint="Stored as the last 4 digits only.">
              <input id="accountNumber" name="accountNumber" className="input mono" placeholder="50200044719931" />
            </Field>
            <Field label="Type" htmlFor="accountType">
              <select id="accountType" name="accountType" className="select" defaultValue="current">
                {ACCOUNT_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="IFSC" htmlFor="ifsc">
              <input id="ifsc" name="ifsc" className="input mono" placeholder="HDFC0001234" />
            </Field>
            <Field label="Notes" htmlFor="notes">
              <input id="notes" name="notes" className="input" placeholder="Primary collection account" />
            </Field>
            <div className="row">
              <SubmitButton>Save account</SubmitButton>
            </div>
          </form>
        </details>
      </Card>

      <Card
        title={`Statements (${statements.length})`}
        description="A statement counts as complete only when its printed closing balance equals opening + credits − debits."
      >
        {statements.length === 0 ? (
          <EmptyState
            title="Nothing filed for this client yet"
            description="The parser backend posts to /api/ca/statements with this client's id; CSV imports land the same way."
          >
            <Link className="btn btn-primary" href={`/ca/upload?clientId=${client.id}`}>
              Ingest a statement
            </Link>
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Account</th>
                  <th>Period</th>
                  <th className="num">Lines</th>
                  <th className="num">Opening</th>
                  <th className="num">Closing</th>
                  <th>Validation</th>
                  <th>Source</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {statements.map((statement) => (
                  <tr key={statement.id}>
                    <td>
                      <Link href={`/ca/clients/${client.id}?statementId=${statement.id}`}>{statement.file_name}</Link>
                      <div className="subtle">{caTimestamp(statement.parsed_at ?? statement.created_at)}</div>
                    </td>
                    <td>
                      {accounts.find((account) => account.id === statement.account_id)?.bank_name ?? "—"}
                    </td>
                    <td className="nowrap">
                      {caDate(statement.period_start)} – {caDate(statement.period_end)}
                    </td>
                    <td className="num">{statement.transaction_count}</td>
                    <td className="num">{caMoney(statement.opening_balance_minor, firm.currency)}</td>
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
                      {statement.duplicate_of ? <Badge tone="muted">duplicate</Badge> : null}
                    </td>
                    <td className="subtle">
                      {statement.source}
                      {statement.parser_name ? ` · ${statement.parser_name}` : ""}
                    </td>
                    <td>
                      <form action={revalidateStatementAction} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="statementId" value={statement.id} />
                        <input type="hidden" name="returnTo" value={`/ca/clients/${client.id}`} />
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

      {selected && report ? (
        <Card
          title={`Balance check · ${selected.file_name}`}
          description="This is the validator's own report, read back from the statement row."
          actions={
            <Link className="btn btn-ghost btn-sm" href={`/ca/transactions?statementId=${selected.id}`}>
              Open {selected.transaction_count} lines
            </Link>
          }
        >
          <CaValidation report={report} />
        </Card>
      ) : null}

      <div className="grid grid-2">
        <Card
          title="Month coverage"
          description="A month with no validated statement is a gap, even if some lines were captured."
        >
          {coverage.length === 0 ? (
            <EmptyState title="No ledger lines yet" description="Coverage appears once a statement has been ingested." />
          ) : (
            <>
              <div className="row">
                <Badge tone={missing.length === 0 ? "success" : "warning"}>
                  {missing.length === 0 ? "Every month covered" : `${missing.length} month(s) to chase`}
                </Badge>
                {missing.length > 0 ? (
                  <span className="subtle">{missing.map((month) => caMonthLabel(month.month)).join(", ")}</span>
                ) : null}
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th className="num">Statements</th>
                      <th className="num">Validated</th>
                      <th className="num">Lines</th>
                      <th className="num">Income</th>
                      <th className="num">Expense</th>
                    </tr>
                  </thead>
                  <tbody>
                    {coverage.map((month) => (
                      <tr key={month.month}>
                        <td>
                          {caMonthLabel(month.month)}
                          {month.missing ? <Badge tone="warning">gap</Badge> : null}
                        </td>
                        <td className="num">{month.statementCount}</td>
                        <td className="num">{month.validatedCount}</td>
                        <td className="num">{month.lineCount}</td>
                        <td className="num">{caMoney(month.incomeMinor, firm.currency)}</td>
                        <td className="num">{caMoney(month.expenseMinor, firm.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        <Card title="Top heads" description="Totals exclude own-account transfers.">
          <div className="stack" style={{ gap: 14 }}>
            {[
              { label: "Expense", rows: expenses },
              { label: "Income", rows: income },
            ].map((group) => (
              <div key={group.label}>
                <h3 className="card-title">{group.label}</h3>
                {group.rows.length === 0 ? (
                  <p className="muted">Nothing categorised under {group.label.toLowerCase()} yet.</p>
                ) : (
                  <ul className="stack" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
                    {group.rows.map((row) => (
                      <li key={row.categoryId}>
                        <Link href={`/ca/transactions?clientId=${client.id}&categoryId=${row.categoryId}`}>
                          {row.name}
                        </Link>{" "}
                        <span className="mono">{caMoney(row.amountMinor, firm.currency)}</span>
                        <span className="subtle"> · {row.lineCount} line(s) · {caPercent(row.shareBps, 0)}</span>
                        {row.children.length > 0 ? (
                          <div className="subtle indent-1">
                            {row.children
                              .slice(0, 3)
                              .map((child) => `${child.name} ${caMoney(child.amountMinor, firm.currency)}`)
                              .join(" · ")}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card
        title="Latest lines"
        actions={
          <Link className="btn btn-ghost btn-sm" href={`/ca/transactions?clientId=${client.id}`}>
            Full ledger
          </Link>
        }
      >
        <CaTxTable
          rows={recent}
          currency={firm.currency}
          categories={categories}
          thresholdBps={firm.confidence_threshold_bps}
          emptyLabel="No transactions for this client yet."
        />
      </Card>

      <Card title="Client record">
        <form action={saveClientAction} className="form-grid">
          <input type="hidden" name="clientId" value={client.id} />
          <input type="hidden" name="returnTo" value={`/ca/clients/${client.id}`} />
          <Field label="Legal name" htmlFor="name">
            <input id="name" name="name" className="input" defaultValue={client.name} required />
          </Field>
          <Field label="Entity type" htmlFor="entityType">
            <select id="entityType" name="entityType" className="select" defaultValue={client.entity_type}>
              {CLIENT_ENTITY_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <Field label="GSTIN" htmlFor="gstin">
            <input id="gstin" name="gstin" className="input mono" defaultValue={client.gstin ?? ""} />
          </Field>
          <Field label="PAN" htmlFor="pan">
            <input id="pan" name="pan" className="input mono" defaultValue={client.pan ?? ""} />
          </Field>
          <Field label="Status" htmlFor="status">
            <select id="status" name="status" className="select" defaultValue={client.status}>
              {CLIENT_STATUSES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes" htmlFor="notes">
            <input id="notes" name="notes" className="input" defaultValue={client.notes ?? ""} />
          </Field>
          <div className="row">
            <SubmitButton>Save client</SubmitButton>
            <span className="subtle">Every change writes an audit row for this firm.</span>
          </div>
        </form>
      </Card>
    </div>
  );
}
