import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import { listClients } from "@/server/ca/repositories/ledger";
import { clientRollups } from "@/server/ca/services/analytics";
import { CLIENT_ENTITY_TYPES, CLIENT_STATUSES } from "@/server/ca/services/clients";
import { saveClientAction, setClientStatusAction } from "@/server/ca/actions/clients";
import { caMoney, caPercent } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The portfolio. A CA's unit of work is a client, not a transaction, so this page is the
 * one place that shows how complete each set of books is — statements ingested, months
 * covered, lines still waiting for a human.
 */
export default async function CaClientsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const search = query(params, "q");
  const status = query(params, "status");

  const clients = listClients(firm.id, { search: search || undefined, status: status || undefined });
  const rollups = new Map(clientRollups(firm.id).map((row) => [row.clientId, row]));

  return (
    <div className="stack">
      <PageHeader title="Clients" description="Each client's ledger is separate; nothing here is visible to another firm.">
        <Link className="btn btn-secondary" href="/ca/upload">
          Ingest a statement
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Find a client">
        <form method="get" className="row">
          <input
            className="input"
            name="q"
            defaultValue={search}
            placeholder="Name, GSTIN or PAN"
            aria-label="Search clients"
            style={{ maxWidth: 280 }}
          />
          <select className="select" name="status" defaultValue={status} aria-label="Status">
            <option value="">Any status</option>
            {CLIENT_STATUSES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          {search || status ? (
            <Link className="btn btn-ghost btn-sm" href="/ca/clients">
              Clear
            </Link>
          ) : null}
        </form>
      </Card>

      <Card title={`Portfolio (${clients.length})`}>
        {clients.length === 0 ? (
          <EmptyState
            title={search || status ? "No client matches that filter" : "No clients yet"}
            description="Add a client, then ingest their bank statements. Account numbers are stored masked."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Entity</th>
                  <th className="num">Accounts</th>
                  <th className="num">Statements</th>
                  <th className="num">Lines</th>
                  <th className="num">Income</th>
                  <th className="num">Expense</th>
                  <th className="num">Review</th>
                  <th>Books</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => {
                  const rollup = rollups.get(client.id);
                  return (
                    <tr key={client.id}>
                      <td>
                        <Link href={`/ca/clients/${client.id}`}>{client.name}</Link>
                        <div className="subtle">
                          {client.gstin ?? "no GSTIN"} · {client.pan ?? "no PAN"}
                        </div>
                      </td>
                      <td className="subtle">{client.entity_type}</td>
                      <td className="num">{rollup?.accountCount ?? 0}</td>
                      <td className="num">{rollup?.statementCount ?? 0}</td>
                      <td className="num">{rollup?.lineCount ?? 0}</td>
                      <td className="num">{caMoney(rollup?.incomeMinor ?? 0, firm.currency)}</td>
                      <td className="num">{caMoney(rollup?.expenseMinor ?? 0, firm.currency)}</td>
                      <td className="num">{rollup?.pendingReview ?? 0}</td>
                      <td>
                        <span className="meter" aria-hidden="true">
                          <span
                            className={`meter-fill ${rollup && rollup.coverageBps < 6000 ? "meter-bad" : rollup && rollup.coverageBps < 10000 ? "meter-warn" : ""}`}
                            style={{ width: `${Math.round((rollup?.coverageBps ?? 0) / 100)}%` }}
                          />
                        </span>
                        <div className="subtle">{caPercent(rollup?.coverageBps ?? 0, 0)} validated</div>
                      </td>
                      <td>
                        <Badge tone={client.status === "active" ? "success" : client.status === "archived" ? "muted" : "warning"}>
                          {client.status}
                        </Badge>
                      </td>
                      <td>
                        <form action={setClientStatusAction} className="row" style={{ gap: 6 }}>
                          <input type="hidden" name="clientId" value={client.id} />
                          <input type="hidden" name="returnTo" value="/ca/clients" />
                          <select className="select" name="status" defaultValue={client.status} aria-label={`Status for ${client.name}`}>
                            {CLIENT_STATUSES.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="btn btn-ghost btn-sm">
                            Set
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Add a client" description="GSTIN and PAN are validated by shape before they are stored.">
        <form action={saveClientAction} className="form-grid">
          <Field label="Legal name" htmlFor="name">
            <input id="name" name="name" className="input" required placeholder="Northside Bakery Pvt Ltd" />
          </Field>
          <Field label="Entity type" htmlFor="entityType">
            <select id="entityType" name="entityType" className="select" defaultValue="company">
              {CLIENT_ENTITY_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
          <Field label="GSTIN" htmlFor="gstin" hint="15 characters — optional, left blank means not recorded">
            <input id="gstin" name="gstin" className="input mono" placeholder="27ABCDE1234F1Z5" />
          </Field>
          <Field label="PAN" htmlFor="pan">
            <input id="pan" name="pan" className="input mono" placeholder="ABCDE1234F" />
          </Field>
          <Field label="What they do" htmlFor="businessDescription">
            <input id="businessDescription" name="businessDescription" className="input" placeholder="Retail bakery, 2 outlets" />
          </Field>
          <Field label="Notes" htmlFor="notes">
            <input id="notes" name="notes" className="input" placeholder="Books closed quarterly" />
          </Field>
          <div className="row">
            <button type="submit" className="btn btn-primary">
              Save client
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
