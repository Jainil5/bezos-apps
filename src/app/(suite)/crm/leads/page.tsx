import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listLeads, listPipelines, listPipelineStages } from "@/server/repositories/crm";
import { getCustomer, listCompanies, listOrganizationUsers } from "@/server/repositories/shared";
import {
  convertLeadAction,
  createLeadAction,
  setLeadStatusAction,
  updateLeadAction,
} from "@/server/actions/crm";
import { LEAD_STATUSES } from "@/server/services/crm";
import { formatDateTime } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "all";
  const search = query(params, "q");
  const owner = query(params, "owner");
  const company = query(params, "company");

  const leads = listLeads(organization.id, {
    status: status === "all" ? undefined : status,
    search: search || undefined,
    ownerUserId: owner || undefined,
    companyId: company || undefined,
  });
  const pipelines = listPipelines(organization.id);
  const defaultPipeline = pipelines.find((item) => item.is_default === 1) ?? pipelines[0] ?? null;
  const stages = defaultPipeline ? listPipelineStages(defaultPipeline.id) : [];
  const users = listOrganizationUsers(organization.id);
  const companies = listCompanies(organization.id);
  const userName = (userId: string | null) =>
    users.find((user) => user.id === userId)?.display_name ?? "Unassigned";

  const filterQuery = new URLSearchParams();
  if (status !== "all") filterQuery.set("status", status);
  if (search) filterQuery.set("q", search);
  if (owner) filterQuery.set("owner", owner);
  if (company) filterQuery.set("company", company);
  const back = filterQuery.size > 0 ? `/crm/leads?${filterQuery.toString()}` : "/crm/leads";

  return (
    <div className="stack">
      <PageHeader
        title="Leads"
        description="Converting a lead creates or reuses the shared customer record and keeps the link."
      />

      <Feedback notice={notice} error={error} />

      <Card title="Add a lead">
        <form action={createLeadAction} className="stack">
          <input type="hidden" name="returnTo" value={back} />
          <div className="form-grid">
            <Field label="Name" htmlFor="lead-name">
              <input id="lead-name" name="name" className="input" required />
            </Field>
            <Field label="Email" htmlFor="lead-email">
              <input id="lead-email" name="email" className="input" type="email" />
            </Field>
            <Field label="Phone" htmlFor="lead-phone">
              <input id="lead-phone" name="phone" className="input" />
            </Field>
            <Field label="Company" htmlFor="lead-company">
              <input id="lead-company" name="companyName" className="input" />
            </Field>
            <Field label="Company record" htmlFor="lead-company-id">
              <select id="lead-company-id" name="companyId" className="select" defaultValue="">
                <option value="">None</option>
                {companies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Owner" htmlFor="lead-owner">
              <select id="lead-owner" name="ownerUserId" className="select" defaultValue="">
                <option value="">Unassigned</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Source" htmlFor="lead-source">
              <input id="lead-source" name="source" className="input" placeholder="Walk-in, referral, website" />
            </Field>
            <Field label="Interest" htmlFor="lead-interest">
              <input id="lead-interest" name="interest" className="input" />
            </Field>
            <Field label="Priority" htmlFor="lead-priority">
              <select id="lead-priority" name="priority" className="select" defaultValue="medium">
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
              </select>
            </Field>
          </div>
          <Field label="Notes" htmlFor="lead-notes">
            <input id="lead-notes" name="notes" className="input" />
          </Field>
          <div className="row">
            <SubmitButton>Add lead</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title="Filters">
        <form method="get" className="row">
          <select name="status" className="select" style={{ maxWidth: "180px" }} defaultValue={status} aria-label="Lead status">
            <option value="all">all</option>
            {LEAD_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value}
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
          <select name="company" className="select" style={{ maxWidth: "200px" }} defaultValue={company} aria-label="Company">
            <option value="">Any company</option>
            {companies.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <input
            name="q"
            className="input"
            style={{ maxWidth: "240px" }}
            placeholder="Search name, email, phone"
            defaultValue={search}
            aria-label="Search leads"
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          <Link className="btn btn-ghost btn-sm" href="/crm/leads">
            Clear
          </Link>
        </form>
      </Card>

      <Card title={`Leads (${leads.length})`}>
        {leads.length === 0 ? (
          <EmptyState title="No leads match" description="Add a lead above, or clear the filters." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Contact</th>
                  <th>Source</th>
                  <th>Priority</th>
                  <th>Owner</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => (
                  <tr key={lead.id}>
                    <td>
                      {lead.name}
                      {lead.company_name ? <div className="subtle">{lead.company_name}</div> : null}
                      {lead.company_id ? (
                        <div className="subtle">
                          <Link href={`/crm/companies/${lead.company_id}`}>Company record</Link>
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {lead.email ?? "—"}
                      {lead.phone ? <div className="subtle">{lead.phone}</div> : null}
                    </td>
                    <td>{lead.source ?? "—"}</td>
                    <td>{lead.priority}</td>
                    <td>{userName(lead.owner_user_id)}</td>
                    <td>
                      <StatusBadge status={lead.status} />
                      {lead.converted_customer_id ? (
                        <div className="subtle">
                          <Link href={`/crm/contacts/${lead.converted_customer_id}`}>
                            {getCustomer(organization.id, lead.converted_customer_id)?.name ?? "Customer"}
                          </Link>
                        </div>
                      ) : null}
                    </td>
                    <td>{formatDateTime(lead.created_at, organization.timezone)}</td>
                    <td>
                      {lead.status === "converted" ? (
                        <span className="muted">Converted</span>
                      ) : (
                        <details>
                          <summary className="btn btn-ghost btn-sm">Manage</summary>
                          <div className="stack" style={{ minWidth: "260px", paddingTop: "8px" }}>
                            <form action={setLeadStatusAction} className="row">
                              <input type="hidden" name="leadId" value={lead.id} />
                              <input type="hidden" name="returnTo" value={back} />
                              <select name="status" className="select" defaultValue={lead.status} aria-label="Lead status">
                                {LEAD_STATUSES.filter((value) => value !== "converted").map((value) => (
                                  <option key={value} value={value}>
                                    {value}
                                  </option>
                                ))}
                              </select>
                              <SubmitButton className="btn btn-secondary btn-sm">Save</SubmitButton>
                            </form>

                            <form action={updateLeadAction} className="stack">
                              <input type="hidden" name="leadId" value={lead.id} />
                              <input type="hidden" name="returnTo" value={back} />
                              <input
                                name="name"
                                className="input"
                                defaultValue={lead.name}
                                aria-label="Lead name"
                                required
                              />
                              <input
                                name="email"
                                className="input"
                                type="email"
                                defaultValue={lead.email ?? ""}
                                placeholder="Email"
                                aria-label="Lead email"
                              />
                              <input
                                name="phone"
                                className="input"
                                defaultValue={lead.phone ?? ""}
                                placeholder="Phone"
                                aria-label="Lead phone"
                              />
                              <input
                                name="companyName"
                                className="input"
                                defaultValue={lead.company_name ?? ""}
                                placeholder="Company"
                                aria-label="Company name"
                              />
                              <select name="companyId" className="select" defaultValue={lead.company_id ?? ""} aria-label="Company record">
                                <option value="">No company record</option>
                                {companies.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name}
                                  </option>
                                ))}
                              </select>
                              <select name="ownerUserId" className="select" defaultValue={lead.owner_user_id ?? ""} aria-label="Owner">
                                <option value="">Unassigned</option>
                                {users.map((user) => (
                                  <option key={user.id} value={user.id}>
                                    {user.display_name}
                                  </option>
                                ))}
                              </select>
                              <input
                                name="source"
                                className="input"
                                defaultValue={lead.source ?? ""}
                                placeholder="Source"
                                aria-label="Source"
                              />
                              <input
                                name="interest"
                                className="input"
                                defaultValue={lead.interest ?? ""}
                                placeholder="Interest"
                                aria-label="Interest"
                              />
                              <select name="priority" className="select" defaultValue={lead.priority} aria-label="Priority">
                                <option value="low">low</option>
                                <option value="medium">medium</option>
                                <option value="high">high</option>
                              </select>
                              <input
                                name="notes"
                                className="input"
                                defaultValue={lead.notes ?? ""}
                                placeholder="Notes"
                                aria-label="Notes"
                              />
                              <SubmitButton className="btn btn-secondary btn-sm">Save details</SubmitButton>
                            </form>

                            <form action={convertLeadAction} className="stack">
                              <input type="hidden" name="leadId" value={lead.id} />
                              <input type="hidden" name="returnTo" value={back} />
                              <label className="checkbox-row">
                                <input type="checkbox" name="createDeal" defaultChecked />
                                Also create a deal
                              </label>
                              <input name="dealTitle" className="input" placeholder="Deal title" />
                              <input
                                name="dealValue"
                                className="input"
                                placeholder={`Deal value (${organization.currency})`}
                              />
                              {defaultPipeline ? (
                                <>
                                  <input type="hidden" name="pipelineId" value={defaultPipeline.id} />
                                  <select name="stageId" className="select" aria-label="Stage">
                                    {stages
                                      .filter((stage) => !stage.is_closed_won && !stage.is_closed_lost)
                                      .map((stage) => (
                                        <option key={stage.id} value={stage.id}>
                                          {stage.name}
                                        </option>
                                      ))}
                                  </select>
                                </>
                              ) : null}
                              <SubmitButton className="btn btn-primary btn-sm">Convert lead</SubmitButton>
                            </form>
                          </div>
                        </details>
                      )}
                    </td>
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
