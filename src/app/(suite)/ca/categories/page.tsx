import Link from "next/link";
import { requireCaContext } from "@/server/ca/context";
import { listCategories, listClients, listRules } from "@/server/ca/repositories/ledger";
import { categoryUsage } from "@/server/ca/services/analytics";
import { CATEGORY_GROUPS, RULE_FIELDS } from "@/server/ca/services/taxonomy";
import {
  addCategoryAction,
  addRuleAction,
  deleteRuleAction,
  retireCategoryAction,
} from "@/server/ca/actions/taxonomy";
import { reapplyRulesAction } from "@/server/ca/actions/review";
import { caMoney, caPercent } from "@/lib/ca-display";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, Field, PageHeader, Stat } from "@/components/ui";
import { BarChart } from "@/components/bar-chart";

export const dynamic = "force-dynamic";

const GROUP_LABELS: Record<string, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfers (own money moving)",
  asset: "Assets",
  liability: "Liabilities",
};

/**
 * The chart of accounts and the rule book — the two things that make the firm's answers
 * repeatable.
 *
 * The AI is only ever allowed to pick from the heads below, so this page is where a firm
 * decides what "answer" can even mean. Rules are ranked client-first: a client's own rule
 * beats a firm-wide one, and both beat the parser's suggestion.
 */
export default async function CaCategoriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { firm } = await requireCaContext();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const categories = listCategories(firm.id);
  const usage = categoryUsage(firm.id);
  const clients = listClients(firm.id);
  const clientNames = new Map(clients.map((row) => [row.id, row.name]));
  const rules = listRules(firm.id);

  const heads = categories.filter((row) => !row.parent_id);
  const children = categories.filter((row) => row.parent_id);
  const activeHeads = heads.filter((row) => row.is_active === 1);
  const unusedRules = rules.filter((rule) => rule.hit_count === 0).length;
  const fired = rules.reduce((sum, rule) => sum + rule.hit_count, 0);

  const clientScope = query(params, "clientId");
  const shownRules = clientScope ? rules.filter((rule) => rule.client_id === clientScope) : rules;

  const usageBars = heads
    .flatMap((head) => {
      const used = usage.get(head.id);
      return used && used.lineCount > 0 ? [{ head: head.name, id: head.id, ...used }] : [];
    })
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .slice(0, 10);

  return (
    <div className="stack">
      <PageHeader
        title="Chart of accounts & rules"
        description="Every amount in this app is filed under one of these heads by one of these rules. The AI picks from this list only — it never invents a category."
      >
        <Link className="btn btn-ghost" href="/ca/review">
          Review queue
        </Link>
        <Link className="btn btn-secondary" href="/ca/analyze">
          Analytics
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Main heads" value={heads.length} hint={`${activeHeads.length} still active`} />
        <Stat label="Sub-categories" value={children.length} hint="two levels deep, no further" />
        <Stat label="Rules" value={rules.length} hint={`${unusedRules} never fired`} />
        <Stat label="Lines classified by rules" value={fired} hint={`${caPercent(firm.confidence_threshold_bps, 0)} auto-trust`} />
      </div>

      <div className="grid grid-2">
        <Card title="Add a main head" description="A head belongs to exactly one group, and the group decides whether it counts as income, expense or neither.">
          <form action={addCategoryAction} className="form-grid">
            <input type="hidden" name="returnTo" value="/ca/categories" />
            <Field label="Name" htmlFor="name">
              <input id="name" name="name" className="input" placeholder="Client reimbursements" required />
            </Field>
            <Field label="Group" htmlFor="grp">
              <select id="grp" name="grp" className="select" defaultValue="expense">
                {CATEGORY_GROUPS.map((grp) => (
                  <option key={grp} value={grp}>
                    {GROUP_LABELS[grp] ?? grp}
                  </option>
                ))}
              </select>
            </Field>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <button type="submit" className="btn btn-primary btn-sm">
                Add head
              </button>
            </div>
          </form>
        </Card>

        <Card title="Add a sub-category" description="A sub-category inherits its group from the head it hangs under.">
          <form action={addCategoryAction} className="form-grid">
            <input type="hidden" name="returnTo" value="/ca/categories" />
            <Field label="Under head" htmlFor="parentId">
              <select id="parentId" name="parentId" className="select" required>
                <option value="">Choose a head…</option>
                {activeHeads.map((head) => (
                  <option key={head.id} value={head.id}>
                    {head.name} ({head.grp})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name" htmlFor="subName">
              <input id="subName" name="name" className="input" placeholder="Card processing fees" required />
            </Field>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <button type="submit" className="btn btn-primary btn-sm">
                Add sub-category
              </button>
            </div>
          </form>
        </Card>
      </div>

      <Card title="What the heads actually carry" description="Lines and rupee value filed under each head, from the stored ledger.">
        {usageBars.length === 0 ? (
          <EmptyState
            title="Nothing filed yet"
            description="Upload a statement — once lines are classified, the heads they landed under show up here."
          >
            <Link className="btn btn-secondary" href="/ca/upload">
              Go to statements
            </Link>
          </EmptyState>
        ) : (
          <BarChart
            title="Top heads by value"
            rows={usageBars.map((entry) => ({
              label: entry.head,
              value: entry.amountMinor,
              valueLabel: `${caMoney(entry.amountMinor, firm.currency)} · ${entry.lineCount} line(s)`,
              href: `/ca/transactions?categoryId=${entry.id}`,
            }))}
          />
        )}
      </Card>

      {CATEGORY_GROUPS.map((grp) => {
        const inGroup = heads.filter((head) => head.grp === grp);
        if (inGroup.length === 0) return null;
        return (
          <Card
            key={grp}
            title={GROUP_LABELS[grp] ?? grp}
            description={`${inGroup.length} head(s) in the “${grp}” group.`}
          >
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Head</th>
                    <th>Sub-categories</th>
                    <th className="num">Lines</th>
                    <th className="num">Value</th>
                    <th>State</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {inGroup.map((head) => {
                    const kids = children.filter((child) => child.parent_id === head.id);
                    const used = usage.get(head.id);
                    return (
                      <tr key={head.id}>
                        <td>
                          <Link href={`/ca/transactions?categoryId=${head.id}`}>{head.name}</Link>
                          <div className="subtle">{head.id}</div>
                        </td>
                        <td>
                          {kids.length === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            <span className="tag-list">
                              {kids.map((child) => (
                                <Badge key={child.id} tone={child.is_active === 1 ? "default" : "muted"}>
                                  {child.name}
                                  {child.is_active === 1 ? "" : " (retired)"}
                                </Badge>
                              ))}
                            </span>
                          )}
                        </td>
                        <td className="num">{used?.lineCount ?? 0}</td>
                        <td className="num">{used ? caMoney(used.amountMinor, firm.currency) : "—"}</td>
                        <td>
                          <Badge tone={head.is_active === 1 ? "success" : "muted"}>
                            {head.is_active === 1 ? "active" : "retired"}
                          </Badge>
                        </td>
                        <td>
                          <form action={retireCategoryAction} className="row" style={{ gap: 6 }}>
                            <input type="hidden" name="categoryId" value={head.id} />
                            <input type="hidden" name="returnTo" value="/ca/categories" />
                            {head.is_active === 1 ? null : <input type="hidden" name="active" value="1" />}
                            <button type="submit" className="btn btn-ghost btn-sm">
                              {head.is_active === 1 ? "Retire" : "Bring back"}
                            </button>
                          </form>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="subtle">
              Retiring a head stops it being offered to new lines and new rules. Transactions already filed under it keep
              their history — the ledger is never rewritten.
            </p>
          </Card>
        );
      })}

      <Card
        title="Add a rule"
        description="A rule says: when this word appears in the narration, merchant or reference, file the line under this head. Client rules win over firm rules."
      >
        <form action={addRuleAction} className="form-grid">
          <input type="hidden" name="returnTo" value="/ca/categories" />
          <Field label="Match text" htmlFor="pattern" hint="Compared upper-cased, as a contains match.">
            <input id="pattern" name="pattern" className="input" placeholder="SWIGGY" required minLength={3} />
          </Field>
          <Field label="Field" htmlFor="field">
            <select id="field" name="field" className="select" defaultValue="narration">
              {RULE_FIELDS.map((field) => (
                <option key={field} value={field}>
                  {field.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Scope" htmlFor="ruleClientId">
            <select id="ruleClientId" name="clientId" className="select" defaultValue={clientScope}>
              <option value="">Whole firm</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name} only
                </option>
              ))}
            </select>
          </Field>
          <Field label="File under" htmlFor="ruleCategory">
            <select id="ruleCategory" name="categoryId" className="select" defaultValue="">
              <option value="">No category — just flag the line</option>
              {activeHeads.map((head) => (
                <option key={head.id} value={head.id}>
                  {head.name} ({head.grp})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sub-category" htmlFor="ruleSub">
            <select id="ruleSub" name="subCategoryId" className="select" defaultValue="">
              <option value="">None</option>
              {children
                .filter((child) => child.is_active === 1)
                .map((child) => {
                  const parent = heads.find((head) => head.id === child.parent_id);
                  return (
                    <option key={child.id} value={child.id}>
                      {parent ? `${parent.name} › ` : ""}
                      {child.name}
                    </option>
                  );
                })}
            </select>
          </Field>
          <Field label="Confidence %" htmlFor="confidencePercent" hint="Below the firm threshold, matched lines still go to review.">
            <input id="confidencePercent" name="confidencePercent" className="input" defaultValue="95" inputMode="numeric" />
          </Field>
          <div className="stack" style={{ gap: 8 }}>
            <label className="checkbox-row">
              <input type="checkbox" name="markTransfer" />
              <span>Treat as an own-account transfer (excluded from income and expense)</span>
            </label>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <button type="submit" className="btn btn-primary btn-sm">
                Save rule
              </button>
            </div>
          </div>
        </form>
      </Card>

      <Card
        title={`Rule book (${shownRules.length})`}
        description="Ordered by the hits each rule has actually produced on this firm's ledger."
        actions={
          <form action={reapplyRulesAction}>
            <input type="hidden" name="clientId" value={clientScope} />
            <input type="hidden" name="returnTo" value="/ca/categories" />
            <button type="submit" className="btn btn-secondary btn-sm">
              Re-run on unreviewed lines
            </button>
          </form>
        }
      >
        {shownRules.length === 0 ? (
          <EmptyState
            title="No rules yet"
            description="Add one above, or accept a suggestion in the review queue with “save as a rule” and the firm builds its book line by line."
          >
            <Link className="btn btn-secondary" href="/ca/review">
              Review queue
            </Link>
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Match</th>
                  <th>Field</th>
                  <th>Does</th>
                  <th>Scope</th>
                  <th className="num">Confidence</th>
                  <th className="num">Hits</th>
                  <th>Origin</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {[...shownRules]
                  .sort((a, b) => b.hit_count - a.hit_count)
                  .map((rule) => (
                    <tr key={rule.id}>
                      <td className="mono">{rule.pattern}</td>
                      <td>{rule.field}</td>
                      <td>
                        {rule.category_id ? (
                          <Link href={`/ca/transactions?categoryId=${rule.category_id}`}>
                            {categories.find((head) => head.id === rule.category_id)?.name ?? "category"}
                          </Link>
                        ) : null}
                        {rule.sub_category_id ? (
                          <span className="muted">
                            {" › "}
                            {categories.find((child) => child.id === rule.sub_category_id)?.name ?? "sub"}
                          </span>
                        ) : null}
                        {rule.mark_transfer === 1 ? (
                          <Badge tone="muted">
                            {rule.category_id ? "also marks transfer" : "marks own-account transfer"}
                          </Badge>
                        ) : null}
                        {!rule.category_id && rule.mark_transfer === 0 ? <span className="muted">flag only</span> : null}
                      </td>
                      <td>
                        {rule.client_id ? (
                          <Link href={`/ca/clients/${rule.client_id}`}>{clientNames.get(rule.client_id) ?? "client"}</Link>
                        ) : (
                          <Badge tone="default">firm-wide</Badge>
                        )}
                      </td>
                      <td className="num mono">{caPercent(rule.confidence_bps, 0)}</td>
                      <td className="num">{rule.hit_count}</td>
                      <td>
                        <Badge tone={rule.origin === "manual" ? "default" : "muted"}>
                          {rule.origin.replace(/_/g, " ")}
                        </Badge>
                      </td>
                      <td>
                        <form action={deleteRuleAction}>
                          <input type="hidden" name="ruleId" value={rule.id} />
                          <input type="hidden" name="returnTo" value="/ca/categories" />
                          <button type="submit" className="btn btn-ghost btn-sm">
                            Remove
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="subtle">
          Removing a rule does not re-sort lines it already classified. Use “re-run on unreviewed lines” after adding a
          rule: lines nobody has touched get re-sorted, and human decisions are left alone.
        </p>
      </Card>
    </div>
  );
}
