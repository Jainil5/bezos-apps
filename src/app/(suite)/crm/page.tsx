import Link from "next/link";
import { requireOrganization } from "@/server/session";
import {
  listDeals,
  listLeads,
  listPipelines,
  listTasks,
} from "@/server/repositories/crm";
import { listConversations } from "@/server/repositories/crm-comms";
import { listRecentActivities, countCustomers } from "@/server/repositories/shared";
import { pipelineSummary } from "@/server/repositories/reports";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Card, EmptyState, Feedback, PageHeader, Stat, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CrmOverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);

  const contacts = countCustomers(organization.id);
  const leads = listLeads(organization.id);
  const openLeads = leads.filter((lead) => lead.status !== "converted" && lead.status !== "unqualified");
  const deals = listDeals(organization.id);
  const openDeals = deals.filter((deal) => deal.status === "open");
  const openValueMinor = openDeals.reduce((total, deal) => total + deal.value_minor, 0);
  const tasks = listTasks(organization.id, { status: "open" });
  const conversations = listConversations(organization.id, { status: "open" });
  const activities = listRecentActivities(organization.id, 12);

  const pipelines = listPipelines(organization.id);
  const pipeline = pipelines.find((item) => item.is_default === 1) ?? pipelines[0] ?? null;
  const stageRows = pipeline ? pipelineSummary(organization.id, pipeline.id) : [];

  return (
    <div className="stack">
      <PageHeader
        title="CRM"
        description="Contacts, leads, deals, tasks and conversations on the shared customer record."
      >
        <Link className="btn btn-primary" href="/crm/leads">
          Add lead
        </Link>
        <Link className="btn btn-secondary" href="/crm/deals">
          Open pipeline
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Contacts" value={contacts} hint="Shared with Invoicer and Reviews AI" />
        <Stat label="Open leads" value={openLeads.length} hint={`${leads.length} total`} />
        <Stat
          label="Open deals"
          value={openDeals.length}
          hint={formatMoney(openValueMinor, organization.currency)}
        />
        <Stat label="Open tasks" value={tasks.length} />
      </div>

      <div className="grid grid-2">
        <Card
          title={pipeline ? `Pipeline: ${pipeline.name}` : "Pipeline"}
          description="Counts and values come from the deals stored in each stage."
          actions={
            <Link className="btn btn-ghost btn-sm" href="/crm/deals">
              Open board
            </Link>
          }
        >
          {stageRows.length === 0 ? (
            <EmptyState
              title="No pipeline yet"
              description="Create a pipeline and its stages in CRM settings."
            />
          ) : (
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
                  {stageRows.map((row) => (
                    <tr key={row.stage_id}>
                      <td>{row.stage_name}</td>
                      <td className="num">{row.deal_count}</td>
                      <td className="num">{formatMoney(row.total_minor, organization.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Inbox"
          description="Conversations are manual records. No WhatsApp, email or SMS provider is connected."
          actions={
            <Link className="btn btn-ghost btn-sm" href="/crm/inbox">
              Open inbox
            </Link>
          }
        >
          {conversations.length === 0 ? (
            <EmptyState title="No open conversations" description="Record a conversation from the inbox." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Channel</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {conversations.slice(0, 6).map((conversation) => (
                    <tr key={conversation.id}>
                      <td>
                        <Link href={`/crm/inbox/${conversation.id}`}>
                          {conversation.subject ?? "Conversation"}
                        </Link>
                      </td>
                      <td>{conversation.channel}</td>
                      <td>
                        <StatusBadge status={conversation.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Recent activity" description="A single timeline across all three apps.">
        {activities.length === 0 ? (
          <EmptyState title="Nothing has happened yet" description="Create a lead, deal or invoice to see activity here." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>App</th>
                  <th>Activity</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((activity) => (
                  <tr key={activity.id}>
                    <td>{formatDateTime(activity.occurred_at, organization.timezone)}</td>
                    <td>{activity.source_app}</td>
                    <td>
                      {activity.title}
                      {activity.description ? <div className="subtle">{activity.description}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="What is not included yet">
        <ul className="plain-list">
          <li>Message delivery through WhatsApp, email or SMS — conversations are recorded manually.</li>
          <li>Campaign sending — campaign drafts are planned audiences only.</li>
          <li>Automations that call external services — those runs are recorded as skipped.</li>
        </ul>
      </Card>
    </div>
  );
}
