import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import { listClients } from "@/server/ca/repositories/ledger";
import { AGENT_EXAMPLES, askAgent, recentQuestions } from "@/server/ca/services/agent";
import { caMoney, caPercent, caTimestamp } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "muted"> = {
  answered: "success",
  unsupported: "warning",
  error: "danger",
};

/**
 * Ask AI — the agent boundary as a page.
 *
 * The rule this screen exists to make visible: a question becomes a query over the ledger,
 * and the query and its rows are shown next to the answer. The model never adds up
 * transactions — if the SQL below cannot be re-run and give the same figure, the answer is
 * not supposed to be trusted.
 */
export default async function CaAskPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm, actor } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const question = query(params, "q").slice(0, 500);
  const clientId = query(params, "clientId");
  const clients = listClients(firm.id);
  const clientNames = new Map(clients.map((row) => [row.id, row.name]));

  const answer = question
    ? askAgent({
        firmId: firm.id,
        question,
        clientId: clientId || null,
        currency: firm.currency,
        actorId: actor?.id ?? null,
      })
    : null;
  const log = recentQuestions(firm.id, 12);
  const scoped = clientId ? `${question} · ${clientNames.get(clientId) ?? "one client"}` : question;

  return (
    <div className="stack">
      <PageHeader
        title="Ask the ledger"
        description="Plain words in, a SQL query out. Every figure is read from the stored transactions — the answer text is only a description of the rows below it."
      >
        <Link className="btn btn-ghost" href="/ca/analyze">
          Fixed reports
        </Link>
        <Link className="btn btn-secondary" href="/api/ca/ask">
          Same thing as JSON
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Ask">
        <form method="get" action="/ca/ask" className="form-grid">
          <Field label="Question" htmlFor="q" hint="Try a period (“last month”, “this financial year”), a merchant, or a category.">
            <input
              id="q"
              name="q"
              className="input"
              defaultValue={question}
              placeholder="Biggest expense category this financial year"
              maxLength={500}
              style={{ minWidth: 320 }}
            />
          </Field>
          <Field label="Limit to client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="select" defaultValue={clientId}>
              <option value="">All clients</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" className="btn btn-primary btn-sm">
              Ask
            </button>
          </div>
        </form>

        <div className="chips">
          {AGENT_EXAMPLES.map((example) => (
            <Link key={example} className="chip" href={`/ca/ask?q=${encodeURIComponent(example)}${clientId ? `&clientId=${clientId}` : ""}`}>
              {example}
            </Link>
          ))}
        </div>
      </Card>

      {!answer ? (
        <Card title="Nothing asked yet">
          <EmptyState
            title="Type a question, or pick one above"
            description="The answer arrives with the exact query that produced it, so a figure can be checked instead of believed."
          />
        </Card>
      ) : (
        <Card
          title={answer.headline}
          description={`“${scoped}”`}
          actions={
            <span className="row" style={{ gap: 8 }}>
              <Badge tone="muted">{answer.intent.replace(/_/g, " ")}</Badge>
              <Badge tone={STATUS_TONE[answer.status] ?? "default"}>{answer.status}</Badge>
            </span>
          }
        >
          <div className="stack" style={{ gap: 12 }}>
            <p style={{ margin: 0 }}>{answer.explanation}</p>

            <div className="evidence">
              <span>
                Period <b>{answer.range ? `${answer.range.label} · ${answer.range.from} → ${answer.range.to}` : "not date-bounded"}</b>
              </span>
              <span>
                Scope <b>{clientId ? (clientNames.get(clientId) ?? "client") : "all clients"}</b>
              </span>
              <span>
                Rows returned <b>{answer.rows.length}</b>
              </span>
              <span>
                Asked <b>{caTimestamp(answer.askedAt)}</b>
              </span>
            </div>

            <div>
              <div className="label" style={{ marginBottom: 6 }}>
                The query the answer came from
              </div>
              <pre className="sql">{answer.sql}</pre>
              {Object.keys(answer.params).length > 0 ? (
                <p className="subtle mono" style={{ margin: "6px 0 0" }}>
                  params: {JSON.stringify(answer.params)}
                </p>
              ) : null}
            </div>

            {answer.columns.length > 0 ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {answer.columns.map((column) => (
                        <th key={column}>{column.replace(/_/g, " ")}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {answer.rows.map((row, index) => (
                      <tr key={index}>
                        {answer.columns.map((column) => (
                          <td key={column} className={typeof row[column] === "number" ? "num mono" : undefined}>
                            {renderCell(row[column], column, firm.currency)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">This question was answered from counts and statements rather than a row set.</p>
            )}

            {answer.caveats.length > 0 ? (
              <div>
                <div className="label" style={{ marginBottom: 6 }}>
                  Read the number with these
                </div>
                <ul className="stack" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
                  {answer.caveats.map((caveat) => (
                    <li key={caveat} className="subtle">
                      {caveat}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {answer.suggestions.length > 0 ? (
              <div className="chips">
                {answer.suggestions.map((suggestion) => (
                  <Link
                    key={suggestion}
                    className="chip"
                    href={`/ca/ask?q=${encodeURIComponent(suggestion)}${clientId ? `&clientId=${clientId}` : ""}`}
                  >
                    {suggestion}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </Card>
      )}

      <Card
        title="Recent questions"
        description="Every question and the query it produced is logged per firm — the audit trail behind an answer."
      >
        {log.length === 0 ? (
          <p className="muted">Nothing asked on this firm yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Intent</th>
                  <th>Status</th>
                  <th className="num">Rows</th>
                  <th>Scope</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {log.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/ca/ask?q=${encodeURIComponent(row.question)}`}>{row.question}</Link>
                      {row.summary ? <div className="subtle">{row.summary}</div> : null}
                    </td>
                    <td>{row.intent ? row.intent.replace(/_/g, " ") : "—"}</td>
                    <td>
                      <Badge tone={STATUS_TONE[row.status] ?? "default"}>{row.status}</Badge>
                    </td>
                    <td className="num">{row.row_count}</td>
                    <td>{row.client_id ? (clientNames.get(row.client_id) ?? "client") : "all clients"}</td>
                    <td className="nowrap subtle">{caTimestamp(row.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-4">
        <Stat label="Provider" value="built-in" hint="no model called from this build" />
        <Stat label="Firm" value={firm.name} hint="answers are scoped to this ledger only" />
        <Stat label="Threshold" value={`${Math.round(firm.confidence_threshold_bps / 100)}%`} hint="below it, lines are reviewed" />
        <Stat label="Currency" value={firm.currency} hint="figures stay in minor units until display" />
      </div>

      <p className="subtle">
        Pointing this at a real model replaces the question → query step only: a <code>POST /api/ca/ask</code> with a
        bearer token returns the same shape, and the SQL and rows still come from the ledger. See{" "}
        <Link href="/ca/settings">firm settings</Link> and api-setup.md.
      </p>
    </div>
  );
}

/** Amount columns are minor units in storage, so they are formatted the ledger's way. */
function renderCell(value: string | number | null, column: string, currency: string): string {
  if (value === null) return "—";
  if (typeof value !== "number") return value;
  if (column.endsWith("_minor")) return caMoney(value, currency);
  if (column === "confidence_bps") return caPercent(value, 1);
  return String(value);
}
