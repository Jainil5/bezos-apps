import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listDeals, listLeads, listPipelines } from "@/server/repositories/crm";
import {
  countContacts,
  countLeadsCreated,
  dealOutcomeSummary,
  pipelineSummary,
} from "@/server/repositories/reports";
import { formatMoney } from "@/lib/money";
import { todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CrmReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const today = todayDateString(organization.timezone);
  const from = query(params, "from") || `${today.slice(0, 7)}-01`;
  const to = query(params, "to") || today;

  const contacts = countContacts(organization.id);
  const leadsCreated = countLeadsCreated(
    organization.id,
    `${from}T00:00:00.000Z`,
    `${to}T23:59:59.999Z`,
  );
  const outcomes = dealOutcomeSummary(organization.id);
  const pipelines = listPipelines(organization.id);
  const deals = listDeals(organization.id);
  const leads = listLeads(organization.id);
  const convertedLeads = leads.filter((lead) => lead.status === "converted").length;

  return (
    <div className="stack">
      <PageHeader
        title="CRM reports"
        description="Figures are calculated from stored leads, deals and contacts."
      >
        <a className="btn btn-secondary" href="/api/exports/customers">
          Export contacts CSV
        </a>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <Card title="Period">
        <form method="get" className="row">
          <label className="label" htmlFor="from">
            From
          </label>
          <input id="from" name="from" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={from} />
          <label className="label" htmlFor="to">
            To
          </label>
          <input id="to" name="to" type="date" className="input" style={{ maxWidth: "170px" }} defaultValue={to} />
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
        </form>
      </Card>

      <div className="grid grid-4">
        <Stat label="Contacts" value={contacts} />
        <Stat label="Leads created" value={leadsCreated} hint={`${from} to ${to}`} />
        <Stat label="Converted leads" value={convertedLeads} hint={`of ${leads.length} total`} />
        <Stat label="Deals" value={deals.length} />
      </div>

      <Card title="Deal outcomes">
        {outcomes.length === 0 ? (
          <EmptyState title="No deals yet" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Outcome</th>
                  <th className="num">Deals</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.map((row) => (
                  <tr key={row.status}>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="num">{row.deal_count}</td>
                    <td className="num">{formatMoney(row.total_minor, organization.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {pipelines.map((pipeline) => (
        <Card
          key={pipeline.id}
          title={`Pipeline: ${pipeline.name}`}
          actions={
            <Link className="btn btn-ghost btn-sm" href={`/crm/deals?pipeline=${pipeline.id}`}>
              Open board
            </Link>
          }
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Stage</th>
                  <th className="num">Deals</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {pipelineSummary(organization.id, pipeline.id).map((row) => (
                  <tr key={row.stage_id}>
                    <td>{row.stage_name}</td>
                    <td className="num">{row.deal_count}</td>
                    <td className="num">{formatMoney(row.total_minor, organization.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}
