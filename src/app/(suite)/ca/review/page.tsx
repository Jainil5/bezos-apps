import Link from "next/link";
import { requireCaContext, scopeId } from "@/server/ca/context";
import {
  getTransaction,
  listCategories,
  listClients,
  listReviewActions,
  listRules,
  listStatements,
  listTransactions,
} from "@/server/ca/repositories/ledger";
import { reviewStats } from "@/server/ca/services/analytics";
import { learnPattern } from "@/server/ca/services/categorize";
import { reapplyRulesAction, reviewTransactionAction } from "@/server/ca/actions/review";
import { caDate, caMoney, caPercent, caTimestamp } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { CaReviewBadge } from "@/components/ca-ui";

export const dynamic = "force-dynamic";

/**
 * The review queue.
 *
 * Nothing reaches this list by accident: a line is here because no rule matched it, because
 * its confidence is below this firm's auto-trust threshold, or because the amount looks too
 * big and too round to wave through. A decision here is written three ways — the row is
 * updated, a review_actions entry records who changed what, and optionally a new rule means
 * the next statement does not ask again.
 */
export default async function CaReviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm, actor } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const clientId = query(params, "clientId");
  const status = query(params, "reviewStatus") || "pending";
  const openId = scopeId(query(params, "tx"), "txn");

  const queue = listTransactions(firm.id, {
    clientId: clientId || null,
    reviewStatus: status === "open" ? null : status,
    sort: "confidence_asc",
    limit: 25,
  }).filter((row) => (status === "open" ? row.review_status === "pending" || row.review_status === "flagged" : true));
  const stats = reviewStats(firm.id, { clientId: clientId || null });
  const clients = listClients(firm.id);
  const categories = listCategories(firm.id);
  const active = categories.filter((row) => row.is_active === 1);
  const heads = active.filter((row) => !row.parent_id);
  const children = active.filter((row) => row.parent_id);
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]));
  const rules = new Map(listRules(firm.id).map((rule) => [rule.id, rule]));
  const statements = new Map(listStatements(firm.id, { limit: 200 }).map((row) => [row.id, row]));
  const focused = openId ? getTransaction(firm.id, openId) : undefined;
  const focusedHistory = focused ? listReviewActions(firm.id, focused.id) : [];
  const back = `/ca/review${clientId ? `?clientId=${clientId}` : ""}`;

  /** The explanation the CA actually needs: why this line was not closed automatically. */
  function reason(row: (typeof queue)[number]): string {
    if (row.review_status === "flagged") {
      return "Large or unusually round amount on a line the rules were confident about — checked by a person.";
    }
    const rule = row.rule_id ? rules.get(row.rule_id) : undefined;
    if (!row.category_id && !rule) {
      return "No rule in the firm or client rule book matched this narration.";
    }
    if (rule) {
      return `Rule "${rule.pattern}" matched at ${caPercent(rule.confidence_bps, 0)}, below this firm's ${caPercent(
        firm.confidence_threshold_bps,
        0,
      )} auto-trust threshold.`;
    }
    return `Only the parser's own suggestion is available (${caPercent(row.confidence_bps, 0)}).`;
  }

  return (
    <div className="stack">
      <PageHeader
        title="Review queue"
        description={`${stats.pending + stats.flagged} line(s) need a person. ${caPercent(stats.automatedBps, 0)} of this book was closed without one.`}
      >
        <Link className="btn btn-ghost" href="/ca/transactions">
          Full ledger
        </Link>
        <Link className="btn btn-secondary" href="/ca/categories">
          Rule book
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Unmatched" value={stats.pending} hint="no rule fired" />
        <Stat label="Flagged" value={stats.flagged} hint="size or roundness" />
        <Stat label="Unclassified value" value={caMoney(stats.uncategorised, firm.currency)} hint="lines with no category" />
        <Stat label="Auto-trust threshold" value={caPercent(firm.confidence_threshold_bps, 0)} hint="set in firm settings" />
      </div>

      <Card title="Queue">
        <form method="get" className="row">
          <Field label="Client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="select" defaultValue={clientId} style={{ minWidth: 200 }}>
              <option value="">All clients</option>
              {clients.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Show" htmlFor="reviewStatus">
            <select id="reviewStatus" name="reviewStatus" className="select" defaultValue={status}>
              <option value="pending">Waiting (no rule, or low confidence)</option>
              <option value="flagged">Flagged as unusual</option>
              <option value="open">Everything still open</option>
            </select>
          </Field>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" className="btn btn-secondary btn-sm">
              Apply
            </button>
          </div>
        </form>

        <form action={reapplyRulesAction} className="row">
          <input type="hidden" name="clientId" value={clientId} />
          <input type="hidden" name="returnTo" value={back} />
          <button type="submit" className="btn btn-ghost btn-sm">
            Re-run the rule book on unreviewed lines
          </button>
          <span className="subtle">
            Useful after adding a rule — lines nobody has touched get re-sorted; reviewed lines are left alone.
          </span>
        </form>
      </Card>

      {queue.length === 0 ? (
        <Card title="Nothing waiting">
          <EmptyState
            title="Queue is clear"
            description="Every line in this scope has a category a person agreed with, or was confident enough to close automatically."
          >
            <Link className="btn btn-secondary" href="/ca/analyze">
              Look at the analytics
            </Link>
          </EmptyState>
        </Card>
      ) : (
        queue.map((row) => {
          const statement = statements.get(row.statement_id);
          const pattern = learnPattern(row);
          const amount = Math.max(row.debit_minor, row.credit_minor);
          return (
            <Card
              key={row.id}
              title={`${row.narration || "Line without a narration"}`}
              description={reason(row)}
              actions={
                <span className="row" style={{ gap: 10 }}>
                  <span className="mono">{caMoney(amount, firm.currency)}</span>
                  <CaReviewBadge status={row.review_status} />
                </span>
              }
            >
              <div className="stack" style={{ gap: 12 }}>
                <div className="evidence">
                  <span>
                    Date <b>{caDate(row.posted_on)}</b>
                  </span>
                  <span>
                    Side <b>{row.direction.replace("_", " ")}</b>
                  </span>
                  <span>
                    Client <b>{clients.find((client) => client.id === row.client_id)?.name ?? row.client_id}</b>
                  </span>
                  <span>
                    Statement{" "}
                    <b>
                      <Link href={`/ca/upload?statementId=${row.statement_id}`}>
                        {statement?.file_name ?? "—"}
                      </Link>
                    </b>
                  </span>
                  <span>
                    Source <b>p{row.source_page ?? "?"} · line {row.source_line ?? "?"}</b>
                  </span>
                  <span>
                    Reference <b className="mono">{row.reference ?? "—"}</b>
                  </span>
                  <span>
                    Current <b>{row.category_id ? categoryNames.get(row.category_id) : "none"}</b>
                    {row.sub_category_id ? <b> › {categoryNames.get(row.sub_category_id)}</b> : null}
                  </span>
                  <span>
                    Confidence <b>{caPercent(row.confidence_bps, 0)}</b> · set by {row.categorised_by.replace(/_/g, " ")}
                  </span>
                </div>

                {row.raw_text ? (
                  <details className="raw">
                    <summary>Raw line as the parser read it</summary>
                    <pre className="sql">{row.raw_text}</pre>
                  </details>
                ) : null}

                <form action={reviewTransactionAction} className="form-grid">
                  <input type="hidden" name="transactionId" value={row.id} />
                  <input type="hidden" name="returnTo" value={back} />
                  <Field label="Category" htmlFor={`category-${row.id}`} hint="Only this firm's chart of accounts is offered.">
                    <select id={`category-${row.id}`} name="categoryId" className="select" defaultValue={row.category_id ?? ""}>
                      <option value="">Keep as it is</option>
                      {heads.map((head) => (
                        <option key={head.id} value={head.id}>
                          {head.name} ({head.grp})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sub-category" htmlFor={`sub-${row.id}`}>
                    <select id={`sub-${row.id}`} name="subCategoryId" className="select" defaultValue={row.sub_category_id ?? ""}>
                      <option value="">None</option>
                      {heads
                        .filter((head) => children.some((child) => child.parent_id === head.id))
                        .map((head) => (
                          <optgroup key={head.id} label={head.name}>
                            {children
                              .filter((child) => child.parent_id === head.id)
                              .map((child) => (
                                <option key={child.id} value={child.id}>
                                  {child.name}
                                </option>
                              ))}
                          </optgroup>
                        ))}
                    </select>
                  </Field>
                  <Field label="Why (audit note)" htmlFor={`note-${row.id}`}>
                    <input id={`note-${row.id}`} name="note" className="input" placeholder="Owner confirms it is personal" />
                  </Field>
                  <div className="stack" style={{ gap: 6 }}>
                    <label className="checkbox-row">
                      <input type="checkbox" name="learnRule" defaultChecked={Boolean(pattern)} disabled={!pattern} />
                      <span>
                        Save as a rule{pattern ? `: match “${pattern}”` : " — no distinctive word in this narration"}
                      </span>
                    </label>
                    <Field label="Rule scope" htmlFor={`scope-${row.id}`}>
                      <select id={`scope-${row.id}`} name="ruleScope" className="select" defaultValue="client">
                        <option value="client">This client only</option>
                        <option value="firm">Whole firm</option>
                      </select>
                    </Field>
                  </div>
                  <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
                    <button type="submit" name="action" value="recategorised" className="btn btn-primary btn-sm">
                      Save decision
                    </button>
                    <button type="submit" name="action" value="approved" className="btn btn-secondary btn-sm">
                      Accept as it is
                    </button>
                    <button type="submit" name="action" value="marked_transfer" className="btn btn-ghost btn-sm">
                      Mark own-account transfer
                    </button>
                    <Link className="btn btn-ghost btn-sm" href={`/ca/transactions?statementId=${row.statement_id}`}>
                      See the statement lines
                    </Link>
                  </div>
                </form>
              </div>
            </Card>
          );
        })
      )}

      {focused ? (
        <Card title={`History · ${focused.narration || focused.id}`}>
          {focusedHistory.length === 0 ? (
            <EmptyState title="No recorded decision yet" description="The first one you save will appear here." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Before</th>
                    <th>After</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {focusedHistory.map((entry) => (
                    <tr key={entry.id}>
                      <td className="nowrap">{caTimestamp(entry.created_at)}</td>
                      <td>
                        <Badge tone="muted">{entry.action.replace(/_/g, " ")}</Badge>
                      </td>
                      <td className="mono subtle">{entry.old_json ?? "—"}</td>
                      <td className="mono subtle">{entry.new_json ?? "—"}</td>
                      <td>{entry.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="subtle" style={{ margin: 0 }}>
            Signed in as {actor?.display_name ?? "—"} · {actor?.role ?? "no firm role recorded"}. Decisions are
            attributed to this user in the firm's audit log.
          </p>
        </Card>
      ) : null}
    </div>
  );
}
