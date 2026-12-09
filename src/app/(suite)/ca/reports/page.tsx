import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import {
  getClient,
  listAccounts,
  listCategories,
  listClients,
  listStatements,
} from "@/server/ca/repositories/ledger";
import {
  categoryBreakdown,
  flowSummary,
  largestTransactions,
  monthlyCashflow,
  reviewStats,
  statementCoverage,
  statementHealth,
  topMerchants,
  uncategorisedMinor,
} from "@/server/ca/services/analytics";
import { caDate, caMoney, caMonthLabel, caPercent } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat, statusTone } from "@/components/ui";
import { BarChart } from "@/components/bar-chart";
import { PrintButton } from "@/components/print-button";

export const dynamic = "force-dynamic";

function fiscalStart(month: string): number {
  const year = Number(month.slice(0, 4));
  const day = Number(month.slice(5, 7));
  return day >= 4 ? year : year - 1;
}

function fiscalLabel(startYear: number): string {
  return `FY ${String(startYear).slice(2)}-${String(startYear + 1).slice(2)}`;
}

/**
 * Client reports.
 *
 * One page per client per financial year — the shape a CA actually hands over. It leads with
 * completeness rather than totals: a book whose statements have not passed balance validation
 * is not ready to be reported on, and the page says so before it shows a single figure.
 */
export default async function CaReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const clients = listClients(firm.id);
  const clientId = query(params, "clientId");
  const client = clientId ? getClient(firm.id, clientId) : undefined;

  const scope = { clientId: client?.id ?? null };
  const history = monthlyCashflow(firm.id, scope);
  const years = [...new Set(history.map((row) => fiscalStart(row.month)))].sort((a, b) => b - a);
  const requested = query(params, "fy");
  const fy = requested && years.includes(Number(requested)) ? Number(requested) : years[0] ?? null;
  const from = fy ? `${fy}-04-01` : null;
  const to = fy ? `${fy + 1}-03-31` : null;
  const period = { ...scope, from, to };
  const periodLabel = fy ? fiscalLabel(fy) : "all time on file";

  const categoryNames = new Map(listCategories(firm.id).map((row) => [row.id, row.name]));

  return (
    <div className="stack">
      <PageHeader
        title="Client reports"
        description="A financial-year summary per client, built from the same aggregates the rest of the app uses."
      >
        <Link className="btn btn-ghost" href="/ca/analyze">
          Interactive analytics
        </Link>
        <Link className="btn btn-secondary" href="/api/ca/ledger">
          Full ledger CSV
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Choose a report">
        <form method="get" action="/ca/reports" className="form-grid">
          <Field label="Client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="select" defaultValue={client?.id ?? ""}>
              <option value="">All clients (index)</option>
              {clients.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Financial year" htmlFor="fy">
            <select id="fy" name="fy" className="select" defaultValue={fy ? String(fy) : ""}>
              {years.map((year) => (
                <option key={year} value={String(year)}>
                  {fiscalLabel(year)}
                </option>
              ))}
            </select>
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" className="btn btn-primary btn-sm">
              Open
            </button>
          </div>
        </form>
      </Card>

      {clients.length === 0 ? (
        <Card title="No clients yet">
          <EmptyState
            title="Add a client first"
            description="Statements and ledger lines belong to a client, so a report needs one."
          >
            <Link className="btn btn-secondary" href="/ca/clients">
              Clients
            </Link>
          </EmptyState>
        </Card>
      ) : !client ? (
        <Card title={`Index · ${periodLabel}`} description="Every client the firm holds, and whether their book is ready to report on.">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th className="num">Money in</th>
                  <th className="num">Money out</th>
                  <th className="num">Net</th>
                  <th className="num">Statements</th>
                  <th>Validated</th>
                  <th className="num">Awaiting review</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {clients.map((row) => {
                  const totals = flowSummary(firm.id, { clientId: row.id, from, to });
                  const health = statementHealth(firm.id, row.id);
                  const open = reviewStats(firm.id, { clientId: row.id, from, to });
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/ca/clients/${row.id}`}>{row.name}</Link>
                        <div className="subtle">{row.entity_type.replace(/_/g, " ")}</div>
                      </td>
                      <td className="num mono">{caMoney(totals.incomeMinor, firm.currency)}</td>
                      <td className="num mono">{caMoney(totals.expenseMinor, firm.currency)}</td>
                      <td className="num mono">{caMoney(totals.netMinor, firm.currency)}</td>
                      <td className="num">{health.total}</td>
                      <td>
                        <Badge tone={health.total > 0 && health.failed === 0 && health.notRun === 0 ? "success" : "warning"}>
                          {caPercent(health.completeBps, 0)}
                        </Badge>
                      </td>
                      <td className="num">{open.pending + open.flagged}</td>
                      <td>
                        <Link className="btn btn-ghost btn-sm" href={`/ca/reports?clientId=${row.id}${fy ? `&fy=${fy}` : ""}`}>
                          Report
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <ClientReport
          firmId={firm.id}
          firmCurrency={firm.currency}
          timezone={firm.timezone}
          client={client}
          period={period}
          periodLabel={periodLabel}
          from={from}
          to={to}
          categoryNames={categoryNames}
        />
      )}
    </div>
  );
}

function ClientReport({
  firmId,
  firmCurrency,
  timezone,
  client,
  period,
  periodLabel,
  from,
  to,
  categoryNames,
}: {
  firmId: string;
  firmCurrency: string;
  timezone: string;
  client: NonNullable<ReturnType<typeof getClient>>;
  period: { clientId: string | null; from: string | null; to: string | null };
  periodLabel: string;
  from: string | null;
  to: string | null;
  categoryNames: Map<string, string>;
}) {
  const totals = flowSummary(firmId, period);
  const months = monthlyCashflow(firmId, period);
  const expenses = categoryBreakdown(firmId, "expense", period, 12);
  const income = categoryBreakdown(firmId, "income", period, 12);
  const merchants = topMerchants(firmId, period, 8);
  const open = reviewStats(firmId, period);
  const loose = uncategorisedMinor(firmId, period);
  const health = statementHealth(firmId, client.id);
  const accounts = new Map(listAccounts(firmId, client.id).map((row) => [row.id, row]));
  const coverage = statementCoverage(firmId, client.id).filter((row) => {
    if (!from || !to) return true;
    return row.month >= from.slice(0, 7) && row.month <= to.slice(0, 7);
  });
  const gaps = coverage.filter((row) => row.missing);
  const statements = listStatements(firmId, { clientId: client.id, limit: 60 }).filter(
    (row) => (!from || row.period_end >= from) && (!to || row.period_start <= to),
  );
  const bigOut = largestTransactions(firmId, { ...period, direction: "debit" }, 5);
  const bigIn = largestTransactions(firmId, { ...period, direction: "credit" }, 5);
  const csv = `/api/ca/ledger?clientId=${client.id}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
  const ready = health.total > 0 && health.failed === 0 && health.notRun === 0 && open.pending + open.flagged === 0;
  const missing = [
    health.failed > 0 ? `${health.failed} statement(s) failed balance validation` : null,
    health.notRun > 0 ? `${health.notRun} statement(s) unchecked` : null,
    open.pending + open.flagged > 0 ? `${open.pending + open.flagged} line(s) awaiting review` : null,
    gaps.length > 0 ? `${gaps.length} month(s) with no validated statement` : null,
  ]
    .filter(Boolean)
    .join("; ");

  return (
    <>
      <Card
        title={`${client.name} · ${periodLabel}`}
        description={`${client.entity_type.replace(/_/g, " ")}${client.gstin ? ` · GSTIN ${client.gstin}` : ""}${
          client.pan ? ` · PAN ${client.pan}` : ""
        }`}
        actions={
          <span className="row" style={{ gap: 8 }}>
            <a className="btn btn-ghost btn-sm" href={csv}>
              Ledger CSV
            </a>
            <PrintButton />
          </span>
        }
      >
        <div className="evidence">
          <span>
            Status <b>{client.status.replace(/_/g, " ")}</b>
          </span>
          <span>
            Period <b>{from && to ? `${caDate(from)} – ${caDate(to)}` : "everything on file"}</b>
          </span>
          <span>
            Statements <b>{health.total}</b>
          </span>
          <span>
            Lines in period <b>{totals.lineCount}</b>
          </span>
          <span>
            First line <b>{caDate(totals.firstOn)}</b>
          </span>
          <span>
            Last line <b>{caDate(totals.lastOn)}</b>
          </span>
        </div>
        {client.business_description ? <p className="subtle">{client.business_description}</p> : null}
      </Card>

      <Card title="Ready to report?" description="A statement is only usable once its printed balances match the lines, and a book is only complete with no line left for a person.">
        <div className="grid grid-4">
          <Stat
            label="Validated statements"
            value={`${health.passed}/${health.total}`}
            hint={`${health.failed} mismatched, ${health.notRun} not checked`}
          />
          <Stat label="Awaiting a person" value={open.pending + open.flagged} hint="lines not yet closed" />
          <Stat
            label="Uncategorised value"
            value={caMoney(loose.debitMinor + loose.creditMinor, firmCurrency)}
            hint={`${loose.lineCount} line(s) in no head`}
          />
          <Stat label="Months covered" value={`${coverage.length - gaps.length}/${coverage.length}`} hint="months with a validated statement" />
        </div>
        <p style={{ margin: "10px 0 0" }}>
          {ready ? (
            <Badge tone="success">Every statement validated and every line closed — these figures can be signed.</Badge>
          ) : (
            <Badge tone="warning">Not complete yet: {missing}.</Badge>
          )}
        </p>
        <div className="row" style={{ marginTop: 10 }}>
          <Link className="btn btn-secondary btn-sm" href={`/ca/review?clientId=${client.id}`}>
            Open the review queue
          </Link>
          <Link className="btn btn-ghost btn-sm" href={`/ca/upload?clientId=${client.id}`}>
            Statements
          </Link>
        </div>
      </Card>

      <div className="grid grid-4">
        <Stat label="Money in" value={caMoney(totals.incomeMinor, firmCurrency)} hint="credits, transfers excluded" />
        <Stat label="Money out" value={caMoney(totals.expenseMinor, firmCurrency)} hint="debits, transfers excluded" />
        <Stat
          label="Net"
          value={caMoney(totals.netMinor, firmCurrency)}
          hint={totals.netMinor >= 0 ? "surplus" : "spend above receipts"}
        />
        <Stat
          label="Own transfers"
          value={caMoney(totals.transferInMinor + totals.transferOutMinor, firmCurrency)}
          hint="not income, not expense"
        />
      </div>

      <Card title="Month by month">
        {months.length === 0 ? (
          <p className="muted">No activity in this period.</p>
        ) : (
          <>
            <BarChart
              title="Money in vs money out"
              rows={[
                ...months.map((row) => ({
                  label: `${caMonthLabel(row.month)} in`,
                  value: row.incomeMinor,
                  valueLabel: caMoney(row.incomeMinor, firmCurrency),
                })),
                ...months.map((row) => ({
                  label: `${caMonthLabel(row.month)} out`,
                  value: row.expenseMinor,
                  valueLabel: caMoney(row.expenseMinor, firmCurrency),
                })),
              ].slice(0, 24)}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">In</th>
                    <th className="num">Out</th>
                    <th className="num">Net</th>
                    <th className="num">Lines</th>
                    <th>Statement</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.map((row) => (
                    <tr key={row.month}>
                      <td>{caMonthLabel(row.month)}</td>
                      <td className="num mono">{caMoney(row.incomeMinor, firmCurrency)}</td>
                      <td className="num mono">{caMoney(row.expenseMinor, firmCurrency)}</td>
                      <td className="num mono">{caMoney(row.incomeMinor - row.expenseMinor, firmCurrency)}</td>
                      <td className="num">{row.lineCount}</td>
                      <td>
                        {row.statementCount === 0 ? (
                          <Badge tone="danger">none filed</Badge>
                        ) : row.validatedCount === 0 ? (
                          <Badge tone="warning">not validated</Badge>
                        ) : (
                          <Badge tone="success">{row.validatedCount} ok</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div className="grid grid-2">
        <Card title="Expense heads" description="Main heads with the sub-categories used under them.">
          {expenses.length === 0 ? (
            <p className="muted">Nothing categorised as expense.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Head</th>
                    <th className="num">Amount</th>
                    <th className="num">Share</th>
                    <th className="num">Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {expenses.map((row) => (
                    <tr key={row.categoryId}>
                      <td>
                        {row.name}
                        {row.children.length > 0 ? (
                          <div className="subtle indent-1">
                            {row.children.map((child) => `${child.name} ${caMoney(child.amountMinor, firmCurrency)}`).join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="num mono">{caMoney(row.amountMinor, firmCurrency)}</td>
                      <td className="num">{caPercent(row.shareBps, 0)}</td>
                      <td className="num">{row.lineCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Income heads" description="Receipts by head — fees, settlements, interest, refunds.">
          {income.length === 0 ? (
            <p className="muted">Nothing categorised as income.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Head</th>
                    <th className="num">Amount</th>
                    <th className="num">Share</th>
                    <th className="num">Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {income.map((row) => (
                    <tr key={row.categoryId}>
                      <td>
                        {row.name}
                        {row.children.length > 0 ? (
                          <div className="subtle indent-1">
                            {row.children.map((child) => `${child.name} ${caMoney(child.amountMinor, firmCurrency)}`).join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="num mono">{caMoney(row.amountMinor, firmCurrency)}</td>
                      <td className="num">{caPercent(row.shareBps, 0)}</td>
                      <td className="num">{row.lineCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Largest payments out">
          <Side rows={bigOut} currency={firmCurrency} categoryNames={categoryNames} />
        </Card>
        <Card title="Largest receipts">
          <Side rows={bigIn} currency={firmCurrency} categoryNames={categoryNames} />
        </Card>
      </div>

      <Card title="Top merchants">
        {merchants.length === 0 ? (
          <p className="muted">No merchant spend recorded.</p>
        ) : (
          <BarChart
            title="Spend"
            rows={merchants.map((row) => ({
              label: row.name,
              value: row.amountMinor,
              valueLabel: `${caMoney(row.amountMinor, firmCurrency)} · ${row.lineCount}`,
            }))}
          />
        )}
      </Card>

      <Card title="Statements in this period" description="What was filed, and whether its balances reconcile.">
        {statements.length === 0 ? (
          <p className="muted">No statement overlaps this period.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Covers</th>
                  <th className="num">Lines</th>
                  <th className="num">Closing</th>
                  <th>Parse</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {statements.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/ca/upload?statementId=${row.id}`}>{row.file_name}</Link>
                      <div className="subtle">
                        {accounts.get(row.account_id)?.bank_name ?? "—"} · via {row.source.replace(/_/g, " ")}
                      </div>
                    </td>
                    <td className="nowrap">
                      {caDate(row.period_start)} – {caDate(row.period_end)}
                    </td>
                    <td className="num">{row.transaction_count}</td>
                    <td className="num mono">{caMoney(row.closing_balance_minor, firmCurrency)}</td>
                    <td>
                      <Badge tone={statusTone(row.parse_status)}>{row.parse_status}</Badge>
                    </td>
                    <td>
                      <Badge tone={row.validation_status === "passed" ? "success" : row.validation_status === "failed" ? "danger" : "warning"}>
                        {row.validation_status.replace(/_/g, " ")}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Notes for this report">
        <ul className="stack" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
          <li className="subtle">
            Own-account transfers are counted separately and excluded from both sides, so moving money between the
            client’s own accounts cannot read as income or expense.
          </li>
          <li className="subtle">
            {loose.lineCount > 0
              ? `${loose.lineCount} line(s) worth ${caMoney(loose.debitMinor + loose.creditMinor, firmCurrency)} carry no head; they are inside the money-in/money-out totals but absent from the category tables.`
              : "Every line in the period carries a head, so the category tables add up to the totals."}
          </li>
          <li className="subtle">
            Categories come from this firm’s chart of accounts only, applied client rule → firm rule → suggested; lines
            below the auto-trust threshold were decided by a person, and those decisions are in the audit trail.
          </li>
          <li className="subtle">
            Account numbers are stored masked. Figures are in {firmCurrency} and dates shown in {timezone}.
          </li>
        </ul>
      </Card>
    </>
  );
}

function Side({
  rows,
  currency,
  categoryNames,
}: {
  rows: ReturnType<typeof largestTransactions>;
  currency: string;
  categoryNames: Map<string, string>;
}) {
  if (rows.length === 0) return <p className="muted">Nothing on this side.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="nowrap">{caDate(row.postedOn)}</td>
              <td>
                {row.narration || <span className="muted">no narration</span>}
                <div className="subtle">
                  {row.merchant ?? "unidentified"}
                  {row.categoryId ? ` · ${categoryNames.get(row.categoryId) ?? "—"}` : " · no head yet"}
                </div>
              </td>
              <td className="num mono">{caMoney(row.amountMinor, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
