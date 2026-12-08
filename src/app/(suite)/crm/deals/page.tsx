import Link from "next/link";
import { requireOrganization } from "@/server/session";
import {
  listDeals,
  listPipelines,
  listPipelineStages,
} from "@/server/repositories/crm";
import {
  getCustomer,
  listCompanies,
  listCustomers,
  listOrganizationUsers,
} from "@/server/repositories/shared";
import { createDealAction, moveDealAction } from "@/server/actions/crm";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const view = query(params, "view") === "table" ? "table" : "board";
  const owner = query(params, "owner");
  const closeFrom = query(params, "closeFrom");
  const closeTo = query(params, "closeTo");

  const pipelines = listPipelines(organization.id);
  const selectedId = query(params, "pipeline");
  const pipeline = pipelines.find((item) => item.id === selectedId) ?? pipelines[0] ?? null;
  const stages = pipeline ? listPipelineStages(pipeline.id) : [];
  const deals = pipeline
    ? listDeals(organization.id, {
        pipelineId: pipeline.id,
        ownerUserId: owner || undefined,
        closeFrom: closeFrom || undefined,
        closeTo: closeTo || undefined,
      })
    : [];
  const customers = listCustomers(organization.id, { limit: 500 });
  const companies = listCompanies(organization.id);
  const users = listOrganizationUsers(organization.id);
  const customerName = (customerId: string | null) =>
    customerId ? getCustomer(organization.id, customerId)?.name ?? "—" : "—";
  const ownerName = (userId: string | null) =>
    users.find((user) => user.id === userId)?.display_name ?? "Unassigned";

  const filterQuery = new URLSearchParams();
  if (pipeline) filterQuery.set("pipeline", pipeline.id);
  filterQuery.set("view", view);
  if (owner) filterQuery.set("owner", owner);
  if (closeFrom) filterQuery.set("closeFrom", closeFrom);
  if (closeTo) filterQuery.set("closeTo", closeTo);
  const back = `/crm/deals?${filterQuery.toString()}`;

  return (
    <div className="stack">
      <PageHeader
        title="Deals & pipeline"
        description="Stages are configurable. Moving a deal records stage history."
      >
        {pipeline ? (
          <Link
            className="btn btn-secondary btn-sm"
            href={`/crm/deals?pipeline=${pipeline.id}&view=${view === "board" ? "table" : "board"}`}
          >
            {view === "board" ? "Table view" : "Board view"}
          </Link>
        ) : null}
        <Link className="btn btn-ghost btn-sm" href="/crm/settings">
          Configure pipelines
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      {pipelines.length === 0 ? (
        <EmptyState
          title="No pipeline yet"
          description="Create a pipeline and its stages in CRM settings before adding deals."
        >
          <Link className="btn btn-primary" href="/crm/settings">
            Open CRM settings
          </Link>
        </EmptyState>
      ) : (
        <>
          <Card title="Pipeline and filters">
            <form method="get" className="row">
              <input type="hidden" name="view" value={view} />
              <select name="pipeline" className="select" style={{ maxWidth: "260px" }} defaultValue={pipeline?.id} aria-label="Pipeline">
                {pipelines.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.is_default ? " (default)" : ""}
                  </option>
                ))}
              </select>
              <select name="owner" className="select" style={{ maxWidth: "200px" }} defaultValue={owner} aria-label="Owner">
                <option value="">Any owner</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name}
                  </option>
                ))}
              </select>
              <input
                name="closeFrom"
                type="date"
                className="input"
                style={{ maxWidth: "170px" }}
                defaultValue={closeFrom}
                aria-label="Expected close from"
              />
              <input
                name="closeTo"
                type="date"
                className="input"
                style={{ maxWidth: "170px" }}
                defaultValue={closeTo}
                aria-label="Expected close to"
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Apply
              </button>
              <Link className="btn btn-ghost btn-sm" href={`/crm/deals?pipeline=${pipeline?.id}`}>
                Clear
              </Link>
            </form>
            <p className="subtle">
              Close-date filters only match deals that have an expected close date.
            </p>
          </Card>

          <Card title="New deal">
            <form action={createDealAction} className="stack">
              <input type="hidden" name="returnTo" value={back} />
              <input type="hidden" name="pipelineId" value={pipeline?.id ?? ""} />
              <div className="form-grid">
                <Field label="Title" htmlFor="deal-title">
                  <input id="deal-title" name="title" className="input" required />
                </Field>
                <Field label="Customer" htmlFor="deal-customer">
                  <select id="deal-customer" name="customerId" className="select" defaultValue="">
                    <option value="">No customer yet</option>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Company" htmlFor="deal-company">
                  <select id="deal-company" name="companyId" className="select" defaultValue="">
                    <option value="">None</option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Stage" htmlFor="deal-stage">
                  <select id="deal-stage" name="stageId" className="select" defaultValue="">
                    <option value="">First open stage</option>
                    {stages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Owner" htmlFor="deal-owner">
                  <select id="deal-owner" name="ownerUserId" className="select" defaultValue="">
                    <option value="">Unassigned</option>
                    {users.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.display_name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={`Value (${organization.currency})`} htmlFor="deal-value">
                  <input id="deal-value" name="value" className="input" defaultValue="0" />
                </Field>
                <Field label="Expected close" htmlFor="deal-close">
                  <input id="deal-close" name="expectedCloseDate" type="date" className="input" />
                </Field>
              </div>
              <Field label="Notes" htmlFor="deal-notes">
                <input id="deal-notes" name="notes" className="input" />
              </Field>
              <div className="row">
                <SubmitButton>Create deal</SubmitButton>
              </div>
            </form>
          </Card>

          {view === "board" ? (
            <div className="kanban">
              {stages.map((stage) => {
                const stageDeals = deals.filter((deal) => deal.stage_id === stage.id);
                const total = stageDeals.reduce((sum, deal) => sum + deal.value_minor, 0);
                return (
                  <div className="kanban-column" key={stage.id}>
                    <div className="kanban-column-header">
                      <strong>{stage.name}</strong>
                      <span className="subtle">
                        {stageDeals.length} · {formatMoney(total, organization.currency)}
                      </span>
                    </div>
                    {stageDeals.length === 0 ? (
                      <p className="subtle">No deals</p>
                    ) : (
                      stageDeals.map((deal) => (
                        <div className="kanban-card" key={deal.id}>
                          <Link href={`/crm/deals/${deal.id}`}>{deal.title}</Link>
                          <div className="subtle">
                            {formatMoney(deal.value_minor, deal.currency)} · {customerName(deal.customer_id)}
                          </div>
                          <div className="subtle">Owner: {ownerName(deal.owner_user_id)}</div>
                          <form action={moveDealAction} className="stack" style={{ gap: "6px", marginTop: "8px" }}>
                            <input type="hidden" name="dealId" value={deal.id} />
                            <input type="hidden" name="returnTo" value={back} />
                            <select name="stageId" className="select" defaultValue={deal.stage_id} aria-label="Move to stage">
                              {stages.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.name}
                                </option>
                              ))}
                            </select>
                            <input
                              name="outcomeReason"
                              className="input"
                              placeholder="Reason if won or lost"
                              aria-label="Outcome reason"
                            />
                            <SubmitButton className="btn btn-secondary btn-sm">Move</SubmitButton>
                          </form>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <Card title={`Deals (${deals.length})`}>
              {deals.length === 0 ? (
                <EmptyState title="No deals in this pipeline" />
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Deal</th>
                        <th>Customer</th>
                        <th>Stage</th>
                        <th>Owner</th>
                        <th className="num">Value</th>
                        <th>Expected close</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deals.map((deal) => (
                        <tr key={deal.id}>
                          <td>
                            <Link href={`/crm/deals/${deal.id}`}>{deal.title}</Link>
                          </td>
                          <td>{customerName(deal.customer_id)}</td>
                          <td>{stages.find((stage) => stage.id === deal.stage_id)?.name ?? "—"}</td>
                          <td>{ownerName(deal.owner_user_id)}</td>
                          <td className="num">{formatMoney(deal.value_minor, deal.currency)}</td>
                          <td>{formatDate(deal.expected_close_date, organization.timezone)}</td>
                          <td>
                            <StatusBadge status={deal.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
