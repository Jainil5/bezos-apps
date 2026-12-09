import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import { listClients } from "@/server/ca/repositories/ledger";
import {
  accountFlows,
  categoryBreakdown,
  flowSummary,
  largestTransactions,
  monthlyCashflow,
  topMerchants,
  uncategorisedMinor,
} from "@/server/ca/services/analytics";
import { caDate, caMoney, caMonthLabel, caPercent } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { BarChart } from "@/components/bar-chart";

export const dynamic = "force-dynamic";

/** First day of the April–March year containing "YYYY-MM". */
function fiscalStart(month: string): number {
  const year = Number(month.slice(0, 4));
  const day = Number(month.slice(5, 7));
  return day >= 4 ? year : year - 1;
}

function fiscalLabel(startYear: number): string {
  return `FY ${String(startYear).slice(2)}-${String(startYear + 1).slice(2)}`;
}

/**
 * Analytics over the stored ledger.
 *
 * Every number here is a GROUP BY on the transactions table — the same query Ask AI runs.
 * Transfers never enter income or expense because each aggregate carries `is_transfer = 0`;
 * that is why "moved ₹2L to savings" does not read as ₹2L of revenue.
 */
export default async function CaAnalyzePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const clients = listClients(firm.id);
  const clientId = query(params, "clientId");
  const scope = { clientId: clientId || null };

  // Fiscal years are derived from the dates actually in the book, so the picker can never
  // offer a period the firm has no statements for.
  const history = monthlyCashflow(firm.id, scope);
  const years = [...new Set(history.map((row) => fiscalStart(row.month)))].sort((a, b) => b - a);
  const requested = query(params, "fy");
  const fy = requested && years.includes(Number(requested)) ? Number(requested) : years[0] ?? null;

  const from = query(params, "from") || (fy ? `${fy}-04-01` : null);
  const to = query(params, "to") || (fy ? `${fy + 1}-03-31` : null);
  const period = { ...scope, from, to };

  const totals = flowSummary(firm.id, period);
  const months = monthlyCashflow(firm.id, period);
  const expenses = categoryBreakdown(firm.id, "expense", period, 10);
  const income = categoryBreakdown(firm.id, "income", period, 10);
  const merchants = topMerchants(firm.id, period, 10);
  const accounts = accountFlows(firm.id, period).filter((row) => row.lineCount > 0);
  const bigOut = largestTransactions(firm.id, { ...period, direction: "debit" }, 6);
  const bigIn = largestTransactions(firm.id, { ...period, direction: "credit" }, 6);
  const loose = uncategorisedMinor(firm.id, period);

  const periodLabel = from && to ? `${caDate(from)} – ${caDate(to)}` : "everything on file";
  const action = `/ca/analyze${clientId ? `?clientId=${clientId}` : ""}`;

  const shareOfExpense = (minor: number) =>
    totals.expenseMinor > 0 ? Math.round((minor * 10_000) / totals.expenseMinor) : 0;

  return (
    <div className="stack">
      <PageHeader
        title="Analytics"
        description={`Aggregates straight from the ledger for ${periodLabel}${fy ? ` (${fiscalLabel(fy)})` : ""}. No figure is estimated.`}
      >
        <Link className="btn btn-ghost" href="/ca/ask">
          Ask in plain words
        </Link>
        <Link className="btn btn-secondary" href={`/api/ca/ledger${clientId ? `?clientId=${clientId}` : ""}`}>
          Download ledger CSV
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Period" description="The scope below is the scope of every table on this page.">
        <form method="get" action={action} className="form-grid">
          <Field label="Client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="select" defaultValue={clientId}>
              <option value="">All clients</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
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
          <Field label="From" htmlFor="from" hint="Overrides the year pick.">
            <input id="from" name="from" className="input" type="date" defaultValue={from ?? ""} />
          </Field>
          <Field label="To" htmlFor="to">
            <input id="to" name="to" className="input" type="date" defaultValue={to ?? ""} />
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" className="btn btn-secondary btn-sm">
              Apply
            </button>
          </div>
        </form>
      </Card>

      {totals.lineCount === 0 ? (
        <Card title="Nothing in this period">
          <EmptyState
            title="No ledger lines for this scope"
            description="Either the client has no statements yet, or this period holds none. Ingest a statement and the tables fill in."
          >
            <Link className="btn btn-secondary" href="/ca/upload">
              Ingest a statement
            </Link>
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-4">
            <Stat label="Money in" value={caMoney(totals.incomeMinor, firm.currency)} hint={`${totals.lineCount} line(s) in scope`} />
            <Stat label="Money out" value={caMoney(totals.expenseMinor, firm.currency)} hint={fy ? fiscalLabel(fy) : "all time"} />
            <Stat
              label="Net"
              value={caMoney(totals.netMinor, firm.currency)}
              hint={totals.netMinor >= 0 ? "surplus over the period" : "spend above receipts"}
            />
            <Stat
              label="Own transfers excluded"
              value={caMoney(totals.transferInMinor + totals.transferOutMinor, firm.currency)}
              hint="moving own money, not income or expense"
            />
          </div>

          {loose.lineCount > 0 ? (
            <Card title="Lines with no category yet">
              <p style={{ margin: 0 }}>
                {loose.lineCount} line(s) worth {caMoney(loose.debitMinor + loose.creditMinor, firm.currency)} carry no
                head. They are counted in “money in / money out” above but appear in no category row, so the breakdowns
                below do not add up to the totals until they are sorted.{" "}
                <Link href="/ca/review">Send them through the review queue</Link>.
              </p>
            </Card>
          ) : null}

          <Card title="Month by month" description="Credits and debits per calendar month, transfers left out of both.">
            <BarChart
              title="Money out per month"
              rows={months.map((row) => ({
                label: caMonthLabel(row.month),
                value: row.expenseMinor,
                valueLabel: caMoney(row.expenseMinor, firm.currency),
                href: `/ca/transactions?from=${row.month}-01&to=${row.month}-31${clientId ? `&clientId=${clientId}` : ""}`,
              }))}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Money in</th>
                    <th className="num">Money out</th>
                    <th className="num">Net</th>
                    <th className="num">Lines</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((row) => (
                    <tr key={row.month}>
                      <td>{caMonthLabel(row.month)}</td>
                      <td className="num mono">{caMoney(row.incomeMinor, firm.currency)}</td>
                      <td className="num mono">{caMoney(row.expenseMinor, firm.currency)}</td>
                      <td className="num mono">
                        {row.netMinor >= 0 ? "+" : "−"}
                        {caMoney(Math.abs(row.netMinor), firm.currency)}
                      </td>
                      <td className="num">{row.lineCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-2">
            <Card title="Where the money went" description="Expense heads with the sub-categories the firm records under them.">
              {expenses.length === 0 ? (
                <p className="muted">No categorised expenses in this period.</p>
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
                        <ExpenseRowGroup key={row.categoryId} row={row} currency={firm.currency} share={shareOfExpense(row.amountMinor)} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title="Where it came from" description="Income heads, same aggregation, opposite side of the ledger.">
              {income.length === 0 ? (
                <p className="muted">No categorised income in this period.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Head</th>
                        <th className="num">Amount</th>
                        <th className="num">Lines</th>
                        <th>Last seen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {income.map((row) => (
                        <tr key={row.categoryId}>
                          <td>
                            <Link href={`/ca/transactions?categoryId=${row.categoryId}${clientId ? `&clientId=${clientId}` : ""}`}>
                              {row.name}
                            </Link>
                            {row.children.length > 0 ? (
                              <div className="subtle indent-1">
                                {row.children
                                  .slice(0, 3)
                                  .map((child) => `${child.name} ${caMoney(child.amountMinor, firm.currency)}`)
                                  .join(" · ")}
                              </div>
                            ) : null}
                          </td>
                          <td className="num mono">{caMoney(row.amountMinor, firm.currency)}</td>
                          <td className="num">{row.lineCount}</td>
                          <td className="nowrap">{caDate(row.largestOn)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <Card title="Top merchants by spend" description="Grouped on the merchant the parser resolved, not on the narration text.">
            {merchants.length === 0 ? (
              <p className="muted">No merchant spend in this period.</p>
            ) : (
              <BarChart
                title="Spend per merchant"
                rows={merchants.map((row) => ({
                  label: row.name,
                  value: row.amountMinor,
                  valueLabel: `${caMoney(row.amountMinor, firm.currency)} · ${row.lineCount} line(s)`,
                  href: `/ca/transactions?search=${encodeURIComponent(row.name)}${clientId ? `&clientId=${clientId}` : ""}`,
                }))}
              />
            )}
          </Card>

          <Card title="Per account" description="Which bank account the money actually moved through.">
            {accounts.length === 0 ? (
              <p className="muted">No account activity in this period.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Client</th>
                      <th className="num">Money in</th>
                      <th className="num">Money out</th>
                      <th className="num">Transfers</th>
                      <th className="num">Lines</th>
                      <th>Latest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((row) => (
                      <tr key={row.accountId}>
                        <td>
                          {row.bankName}
                          <div className="subtle mono">
                            {row.accountMasked ?? "—"} · {row.accountType.replace(/_/g, " ")}
                          </div>
                        </td>
                        <td>
                          <Link href={`/ca/clients/${row.clientId}`}>{row.clientName}</Link>
                        </td>
                        <td className="num mono">{caMoney(row.incomeMinor, firm.currency)}</td>
                        <td className="num mono">{caMoney(row.expenseMinor, firm.currency)}</td>
                        <td className="num mono">{row.transferMinor ? caMoney(row.transferMinor, firm.currency) : "—"}</td>
                        <td className="num">{row.lineCount}</td>
                        <td className="nowrap">{caDate(row.lastOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="grid grid-2">
            <Card title="Largest payments out" description="Worth checking against an approval, or a rule the firm has never seen.">
              <LargestList rows={bigOut} currency={firm.currency} label="Money out" />
            </Card>
            <Card title="Largest receipts" description="Every receipt links back to the statement line it was read from.">
              <LargestList rows={bigIn} currency={firm.currency} label="Money in" />
            </Card>
          </div>

          <p className="subtle">
            Confidence, category and amount all come from stored rows; the charts only draw them. The same aggregations
            answer plain-language questions on the <Link href="/ca/ask">Ask AI</Link> page, with the SQL shown next to
            every answer.
          </p>
        </>
      )}
    </div>
  );
}

function ExpenseRowGroup({
  row,
  currency,
  share,
}: {
  row: ReturnType<typeof categoryBreakdown>[number];
  currency: string;
  share: number;
}) {
  return (
    <>
      <tr>
        <td>
          <Link href={`/ca/transactions?categoryId=${row.categoryId}`}>{row.name}</Link>
        </td>
        <td className="num mono">{caMoney(row.amountMinor, currency)}</td>
        <td className="num">{caPercent(share, 0)}</td>
        <td className="num">{row.lineCount}</td>
      </tr>
      {row.children.map((child) => (
        <tr key={child.categoryId}>
          <td className="indent-1 subtle">
            <Link href={`/ca/transactions?categoryId=${row.categoryId}`}>{child.name}</Link>
          </td>
          <td className="num mono subtle">{caMoney(child.amountMinor, currency)}</td>
          <td></td>
          <td className="num subtle">{child.lineCount}</td>
        </tr>
      ))}
    </>
  );
}

function LargestList({
  rows,
  currency,
  label,
}: {
  rows: ReturnType<typeof largestTransactions>;
  currency: string;
  label: string;
}) {
  if (rows.length === 0) return <p className="muted">Nothing on this side of the ledger in the period.</p>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {rows.map((row) => (
        <div className="row" key={row.id} style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span>
            <div>{row.narration || <span className="muted">no narration</span>}</div>
            <div className="subtle">
              {caDate(row.postedOn)} · {row.merchant ?? "unidentified"}
            </div>
          </span>
          <span className="row" style={{ gap: 8 }}>
            <Badge tone="muted">{label}</Badge>
            <Link className="mono" href={`/ca/review?tx=${row.id}`}>
              {caMoney(row.amountMinor, currency)}
            </Link>
          </span>
        </div>
      ))}
    </div>
  );
}
