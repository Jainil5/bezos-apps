import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import { resolveCaDbPath } from "@/server/ca/connection";
import { CA_TOKEN_ENV } from "@/server/ca/api-auth";
import { listClients, listFirmUsers, listStatements } from "@/server/ca/repositories/ledger";
import { firmAudit } from "@/server/ca/services/firm";
import { reviewStats } from "@/server/ca/services/analytics";
import { caPercent, caTimestamp } from "@/lib/ca-display";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { saveSettingsAction } from "@/server/ca/actions/settings";

export const dynamic = "force-dynamic";

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];

/**
 * Firm settings: the two dials that decide how much work the AI does unsupervised, plus the
 * machine-access boundary and the audit trail.
 *
 * Nothing here reveals a secret. The ingest token is reported as configured or not, never as
 * a value — the only place it exists is the server environment.
 */
export default async function CaSettingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm, actor, session } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const users = listFirmUsers(firm.id);
  const userNames = new Map(users.map((row) => [row.id, row.display_name || row.email]));
  const audit = firmAudit(firm.id, 60);
  const stats = reviewStats(firm.id);
  const clients = listClients(firm.id);
  const statements = listStatements(firm.id, { limit: 500 });
  const tokenConfigured = Boolean(process.env[CA_TOKEN_ENV]?.trim());

  return (
    <div className="stack">
      <PageHeader
        title="Firm settings"
        description="Practice-level preferences for CA Assist. They apply to every client in this firm and to no other firm."
      >
        <Link className="btn btn-ghost" href="/ca/categories">
          Chart &amp; rules
        </Link>
        <Link className="btn btn-secondary" href="/ca">
          Overview
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Clients" value={clients.length} hint={`${clients.filter((row) => row.status === "active").length} active`} />
        <Stat label="Statements" value={statements.length} hint={`${statements.filter((row) => row.validation_status === "passed").length} validated`} />
        <Stat label="Ledger lines" value={stats.total} hint={`${stats.auto + stats.reviewed} closed without a person`} />
        <Stat label="Below threshold" value={stats.lowConfidence} hint="lines a human had to agree with" />
      </div>

      <Card
        title="Practice"
        description="The auto-trust threshold is the single dial that decides how much of the book the rules are allowed to close on their own."
      >
        <form action={saveSettingsAction} className="form-grid">
          <input type="hidden" name="returnTo" value="/ca/settings" />
          <Field label="Firm name" htmlFor="name">
            <input id="name" name="name" className="input" defaultValue={firm.name} required />
          </Field>
          <Field label="Timezone" htmlFor="timezone" hint="Statement dates are calendar dates; this governs timestamps.">
            <select id="timezone" name="timezone" className="select" defaultValue={firm.timezone}>
              {Array.from(new Set([firm.timezone, ...TIMEZONES])).map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Auto-trust threshold (%)"
            htmlFor="confidencePercent"
            hint={`Currently ${caPercent(firm.confidence_threshold_bps, 0)}. A matched line below this goes to review instead of being filed.`}
          >
            <input
              id="confidencePercent"
              name="confidencePercent"
              className="input"
              defaultValue={String(Math.round(firm.confidence_threshold_bps / 100))}
              inputMode="numeric"
            />
          </Field>
          <Field label="Retention (days)" htmlFor="retentionDays" hint="Blank keeps the firm default. Parsed source files are what this window applies to.">
            <input
              id="retentionDays"
              name="retentionDays"
              className="input"
              defaultValue={firm.retention_days === null ? "" : String(firm.retention_days)}
              inputMode="numeric"
            />
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" className="btn btn-primary btn-sm">
              Save settings
            </button>
          </div>
        </form>

        <p className="subtle">
          Raising the threshold sends more lines to the review queue and slows the book down; lowering it lets more
          auto-classification through. {stats.pending + stats.flagged} line(s) are waiting now.{" "}
          <Link href="/ca/review">Review queue</Link>.
        </p>
      </Card>

      <Card
        title="Machine access"
        description="The parser backend and the agent are separate APIs, not pages. This build never calls out; it exposes the doors."
      >
        <div className="evidence">
          <span>
            Ingest secret <b>{tokenConfigured ? "configured" : "not set"}</b>
          </span>
          <span>
            Environment variable <b className="mono">{CA_TOKEN_ENV}</b>
          </span>
          <span>
            Tenant key <b className="mono">firms.external_organization_id</b>
          </span>
          <span>
            This firm <b className="mono">{firm.id}</b>
          </span>
        </div>

        <pre className="sql">{`# parser backend → writes the ledger
curl -X POST http://localhost:3000/api/ca/statements \\
  -H "content-type: application/json" \\
  -H "x-ca-ingest-token: \$${CA_TOKEN_ENV}" \\
  -d '{
    "firm_id": "${firm.id}",
    "client_id": "clt_…",
    "account_id": "acc_…",
    "source": "parser",
    "statement": {
      "file_name": "hdfc-2026-04.csv",
      "bank": "HDFC",
      "period": { "start": "2026-04-01", "end": "2026-04-30" },
      "opening_balance": 120000.00,
      "closing_balance": 98500.00,
      "transactions": [
        { "date": "2026-04-03", "narration": "UPI/SWIGGY/…", "debit": 1240.0,
          "credit": 0, "balance": 118760.0, "category_suggestion": "Food & dining" }
      ]
    }
  }'

# agent → asks the ledger
curl -X POST http://localhost:3000/api/ca/ask \\
  -H "content-type: application/json" \\
  -H "x-ca-ingest-token: \$${CA_TOKEN_ENV}" \\
  -d '{ "firm_id": "${firm.id}", "question": "Total expenses last month" }'`}
        </pre>

        <ul className="stack" style={{ gap: 6, margin: "10px 0 0", paddingLeft: 18 }}>
          <li className="subtle">
            <b>POST /api/ca/statements</b> is the only write path. It validates the printed balances against the lines
            before the statement is called complete, dedupes on the parsed content, then classifies through the rule
            book. A statement that fails validation is stored with its findings, never silently accepted.
          </li>
          <li className="subtle">
            <b>GET/POST /api/ca/ask</b> answers from SQL over this firm’s ledger and returns the query and rows with the
            answer. It does not send raw transactions to a model to add up.
          </li>
          <li className="subtle">
            <b>GET /api/ca/ledger</b> is the same filtered view the transactions page shows, as CSV.
          </li>
          <li className="subtle">
            Without <span className="mono">{CA_TOKEN_ENV}</span> set, machine calls are refused outright and these
            routes are session-only — an unset secret is not a shared secret.
          </li>
        </ul>
        <p className="subtle" style={{ marginBottom: 0 }}>
          Payload shape, status codes and what each route writes are spelled out in <b>api-setup.md</b>.
        </p>
      </Card>

      <Card title="Where the data lives" description="CA Assist is a separate product with its own database file and its own migrations.">
        <div className="table-wrap">
          <table className="table">
            <tbody>
              <tr>
                <td>Database file</td>
                <td className="mono">{resolveCaDbPath()}</td>
              </tr>
              <tr>
                <td>Override</td>
                <td className="mono">BEZOS_CA_DB_PATH (or BEZOS_DATA_DIR)</td>
              </tr>
              <tr>
                <td>Migrations</td>
                <td className="mono">src/server/db/migrations-ca/001_ca_assist.sql</td>
              </tr>
              <tr>
                <td>Tables</td>
                <td className="mono">
                  firms, firm_users, clients, accounts, categories, statements, transactions, rules, review_actions,
                  agent_queries, audit
                </td>
              </tr>
              <tr>
                <td>Tenancy</td>
                <td className="mono">every query is scoped by firm_id first</td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul className="stack" style={{ gap: 6, margin: "12px 0 0", paddingLeft: 18 }}>
          <li className="subtle">
            Account numbers are stored masked (last four digits only) — the full number is never written to this file.
          </li>
          <li className="subtle">
            Money is kept in minor units and confidence in basis points, so a rupee figure is never a float.
          </li>
          <li className="subtle">
            Every category change records who made it, what it was before and after, and why, in{" "}
            <span className="mono">review_actions</span>; settings and ingestion land in{" "}
            <span className="mono">audit</span>.
          </li>
          <li className="subtle">
            Handling follows the DPDP Act 2023: firm data stays inside the firm, retention is a setting rather than a
            default forever, and the ledger keeps the source line each figure came from.
          </li>
        </ul>
      </Card>

      <Card title="People in this firm" description="Suite users are mapped to firm roles on first use of CA Assist.">
        {users.length === 0 ? (
          <EmptyState title="No users recorded yet" description="Opening CA Assist records the signed-in user." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Since</th>
                </tr>
              </thead>
              <tbody>
                {users.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.display_name}
                      {actor && row.id === actor.id ? <Badge tone="success">you</Badge> : null}
                    </td>
                    <td className="subtle mono">{row.email}</td>
                    <td>
                      <Badge tone={row.role === "owner" ? "default" : "muted"}>{row.role}</Badge>
                    </td>
                    <td className="nowrap">{caTimestamp(row.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="subtle" style={{ marginBottom: 0 }}>
          Signed in as {session.user.display_name} ({session.user.email}) · workspace mapping{" "}
          {firm.external_organization_id ?? "none"}.
        </p>
      </Card>

      <Card title="Audit trail" description="Most recent firm-level events. Category decisions are on the review queue, per line.">
        {audit.length === 0 ? (
          <EmptyState title="Nothing recorded yet" description="Settings changes, ingests and rule edits appear here." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>By</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((row) => (
                  <tr key={row.id}>
                    <td className="nowrap">{caTimestamp(row.created_at)}</td>
                    <td className="mono">{row.action}</td>
                    <td>
                      {row.entity_type}
                      <div className="subtle mono">{row.entity_id}</div>
                    </td>
                    <td>{row.actor_id ? (userNames.get(row.actor_id) ?? row.actor_id) : <span className="muted">system / api</span>}</td>
                    <td className="subtle mono">{row.metadata_json ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
