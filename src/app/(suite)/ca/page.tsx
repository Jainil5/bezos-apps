import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import {
  listClients,
  listStatements,
  listCategories,
} from "@/server/ca/repositories/ledger";
import {
  categoryBreakdown,
  flowSummary,
  monthlyCashflow,
  reviewStats,
  statementHealth,
  topMerchants,
  uncategorisedMinor,
} from "@/server/ca/services/analytics";
import { financialYearOf, recentQuestions } from "@/server/ca/services/agent";
import { resolveCaDbPath } from "@/server/ca/connection";
import { caMoney, caMonthLabel, caPercent, caDate, caTimestamp } from "@/lib/ca-display";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, PageHeader, Stat } from "@/components/ui";
import { BarChart } from "@/components/bar-chart";

export const dynamic = "force-dynamic";

/**
 * The practice overview. Every number here is a query over the CA ledger database — no
 * figure is carried over from the suite workspace, which is the point of the separate
 * product: the same sign-in, a different set of books.
 */
export default async function CaOverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm, actor } = await requireCaContext();
  const { notice, error } = feedback(await searchParams);

  const clients = listClients(firm.id);
  const clientNames = new Map(clients.map((row) => [row.id, row.name]));
  const statements = listStatements(firm.id, { limit: 8 });
  const stats = reviewStats(firm.id);
  const health = statementHealth(firm.id);
  const ledger = flowSummary(firm.id);
  const months = monthlyCashflow(firm.id).slice(-6);
  const expenses = categoryBreakdown(firm.id, "expense", {}, 6);
  const merchants = topMerchants(firm.id, {}, 6);
  const uncategorised = uncategorisedMinor(firm.id);
  const questions = recentQuestions(firm.id, 5);
  const period = ledger.firstOn ? financialYearOf(ledger.firstOn) : null;

  return (
    <div className="stack">
      <PageHeader
        title="CA Assist"
        description={
          period
            ? `${firm.name} · books from ${caDate(ledger.firstOn)} to ${caDate(ledger.lastOn)}`
            : `${firm.name} · no transactions ingested yet`
        }
      >
        <Link className="btn btn-secondary" href="/ca/clients">
          Clients
        </Link>
        <Link className="btn btn-primary" href="/ca/upload">
          Ingest a statement
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat
          label="Clients"
          value={clients.length}
          hint={`${clients.filter((row) => row.status === "active").length} active`}
        />
        <Stat label="Ledger lines" value={ledger.lineCount} hint="from parsed statements" />
        <Stat
          label="Awaiting review"
          value={stats.pending + stats.flagged}
          hint={`${stats.flagged} flagged as unusual`}
        />
        <Stat
          label="Statements validated"
          value={caPercent(health.completeBps, 0)}
          hint={`${health.passed} of ${health.total} complete`}
        />
      </div>

      <Card
        title="Money in, money out"
        description="Own-account transfers are excluded by the query itself, so moving cash between a client's own accounts never reads as income."
        actions={
          <Link className="btn btn-ghost btn-sm" href="/ca/analyze">
            Full analytics
          </Link>
        }
      >
        {ledger.lineCount === 0 ? (
          <EmptyState
            title="Nothing to analyse yet"
            description="Ingest a statement — the parser backend posts into /api/ca/statements, or upload a CSV here."
          >
            <Link className="btn btn-primary" href="/ca/upload">
              Go to statements
            </Link>
          </EmptyState>
        ) : (
          <div className="stack" style={{ gap: 16 }}>
            <div className="grid grid-4">
              <Stat label="Income" value={caMoney(ledger.incomeMinor, firm.currency)} />
              <Stat label="Expense" value={caMoney(ledger.expenseMinor, firm.currency)} />
              <Stat label="Net" value={caMoney(ledger.netMinor, firm.currency)} />
              <Stat
                label="Transfers"
                value={caMoney(ledger.transferInMinor + ledger.transferOutMinor, firm.currency)}
                hint="not counted above"
              />
            </div>
            <BarChart
              title="Income by month"
              rows={months.map((row) => ({
                label: caMonthLabel(row.month),
                value: row.incomeMinor,
                valueLabel: caMoney(row.incomeMinor, firm.currency),
              }))}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Lines</th>
                    <th className="num">Income</th>
                    <th className="num">Expense</th>
                    <th className="num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((row) => (
                    <tr key={row.month}>
                      <td>{caMonthLabel(row.month)}</td>
                      <td className="num">{row.lineCount}</td>
                      <td className="num">{caMoney(row.incomeMinor, firm.currency)}</td>
                      <td className="num">{caMoney(row.expenseMinor, firm.currency)}</td>
                      <td className="num">{caMoney(row.netMinor, firm.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      <div className="grid grid-2">
        <Card
          title="Where the money went"
          actions={
            <Link className="btn btn-ghost btn-sm" href="/ca/categories">
              Chart & rules
            </Link>
          }
        >
          <BarChart
            title="Expense heads"
            rows={expenses.map((row) => ({
              label: row.name,
              value: row.amountMinor,
              valueLabel: `${caMoney(row.amountMinor, firm.currency)} · ${caPercent(row.shareBps, 0)}`,
              href: `/ca/transactions?categoryId=${row.categoryId}`,
            }))}
            emptyLabel="No expense has been categorised yet."
          />
        </Card>

        <Card
          title="Biggest payees"
          description="Merchants are read out of the narration by the parser, not looked up anywhere."
          actions={
            <Link className="btn btn-ghost btn-sm" href="/ca/ask">
              Ask about one
            </Link>
          }
        >
          <BarChart
            title="Debit totals by merchant"
            rows={merchants.map((row) => ({
              label: row.name,
              value: row.amountMinor,
              valueLabel: `${caMoney(row.amountMinor, firm.currency)} · ${row.lineCount} line(s)`,
              href: `/ca/transactions?search=${encodeURIComponent(row.name)}`,
            }))}
            emptyLabel="No debits recorded yet."
          />
        </Card>
      </div>

      <Card
        title="Needs attention"
        description="A statement is only complete when its printed balances match its lines — that gate is what these counts come from."
      >
        <div className="grid grid-4">
          <Stat
            label="Balance mismatches"
            value={health.failed}
            hint={health.failed === 0 ? "all statements reconcile" : "cannot be closed yet"}
          />
          <Stat label="Unclassified lines" value={stats.uncategorised} hint={`${caMoney(uncategorised.debitMinor + uncategorised.creditMinor, firm.currency)} of value`} />
          <Stat label="Below threshold" value={stats.lowConfidence} hint={`auto-trust at ${caPercent(firm.confidence_threshold_bps, 0)}`} />
          <Stat label="Human touches needed" value={stats.pending + stats.flagged} hint={`${caPercent(stats.automatedBps, 0)} sorted without a person`} />
        </div>
        <div className="row">
          <Link className="btn btn-secondary btn-sm" href="/ca/review">
            Open the review queue
          </Link>
          <Link className="btn btn-ghost btn-sm" href="/ca/upload?validation=failed">
            Show failed statements
          </Link>
        </div>
      </Card>

      <Card
        title="Recent statements"
        actions={
          <Link className="btn btn-ghost btn-sm" href="/ca/upload">
            All statements
          </Link>
        }
      >
        {statements.length === 0 ? (
          <EmptyState
            title="No statements ingested"
            description="The parser backend posts the statement contract to /api/ca/statements; CSV files can be imported from this app."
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
                  <th>Validation</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {statements.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/ca/upload?statementId=${row.id}`}>{row.file_name}</Link>
                    </td>
                    <td>
                      <Link href={`/ca/clients/${row.client_id}`}>{clientNames.get(row.client_id) ?? "—"}</Link>
                    </td>
                    <td className="nowrap">
                      {caDate(row.period_start)} – {caDate(row.period_end)}
                    </td>
                    <td className="num">{row.transaction_count}</td>
                    <td>
                      <Badge tone={row.validation_status === "passed" ? "success" : row.validation_status === "failed" ? "danger" : "warning"}>
                        {row.validation_status.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="subtle">
                      {row.source} · {row.parser_name ?? "manual"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-2">
        <Card
          title="Last questions asked"
          description="Every Ask AI answer is logged with the SQL that produced it."
          actions={
            <Link className="btn btn-ghost btn-sm" href="/ca/ask">
              Ask AI
            </Link>
          }
        >
          {questions.length === 0 ? (
            <EmptyState title="Nobody has asked yet" description="Try “biggest expense this financial year”." />
          ) : (
            <ul className="stack" style={{ gap: 8, margin: 0, paddingLeft: 18 }}>
              {questions.map((row) => (
                <li key={row.id}>
                  {row.question}
                  <div className="subtle">
                    {row.intent ?? "—"} · {row.row_count} row(s) · {caTimestamp(row.created_at)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Where this data lives">
          <div className="evidence">
            <span>
              Ledger database <b className="mono">{resolveCaDbPath()}</b>
            </span>
            <span>
              Firm id <b className="mono">{firm.id}</b>
            </span>
            <span>
              Currency <b>{firm.currency}</b>
            </span>
            <span>
              Timezone <b>{firm.timezone}</b>
            </span>
            <span>
              Auto-trust threshold <b>{caPercent(firm.confidence_threshold_bps, 0)}</b>
            </span>
            <span>
              Signed in as <b>{actor?.display_name ?? "—"}</b>
            </span>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {listCategories(firm.id).length} accounts in this firm's chart, and none of them shared with another
            firm. CA Assist reads and writes only this file — the suite database is untouched by it.
          </p>
        </Card>
      </div>
    </div>
  );
}
