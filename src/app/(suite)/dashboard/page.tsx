import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listRecentActivities } from "@/server/repositories/shared";
import { listInvoices } from "@/server/repositories/invoicer";
import { listDeals } from "@/server/repositories/crm";
import { listReviewRequests, listSubmissions } from "@/server/repositories/reviews";
import { countContacts } from "@/server/repositories/reports";
import { firmDashboard } from "@/server/ca/services/firm";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Badge, Card, EmptyState, Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);

  const invoices = listInvoices(organization.id);
  const contacts = countContacts(organization.id);
  const deals = listDeals(organization.id);
  const requests = listReviewRequests(organization.id);
  const submissions = listSubmissions(organization.id);
  const activities = listRecentActivities(organization.id, 12);
  const ca = firmDashboard(organization.id);

  const openDeals = deals.filter((deal) => deal.status === "open").length;
  const outstandingMinor = invoices
    .filter((invoice) => !["draft", "cancelled", "void"].includes(invoice.status))
    .reduce((sum, invoice) => sum + Math.max(0, invoice.balance_minor), 0);

  const apps = [
    {
      href: "/invoicer",
      name: "Invoicer",
      description: "Create invoices, manage payments and track what customers owe.",
      status:
        invoices.length === 0
          ? "No invoices yet"
          : `${invoices.length} invoice(s), ${outstandingMinor === 0 ? "nothing outstanding" : "balance outstanding"}`,
    },
    {
      href: "/crm",
      name: "CRM",
      description: "Manage customers, leads, conversations and sales follow-ups.",
      status:
        contacts === 0 && deals.length === 0
          ? "No contacts or deals yet"
          : `${contacts} contact(s), ${openDeals} open deal(s)`,
    },
    {
      href: "/reviews",
      name: "Reviews AI",
      description:
        "Collect customer feedback and understand what customers think about your products and services.",
      status:
        requests.length === 0
          ? "No review requests yet"
          : `${requests.length} request(s), ${submissions.length} submission(s)`,
    },
    {
      href: "/ca",
      name: "CA Assist",
      description:
        "Bank statements parsed into a transaction ledger, categorised with a fixed chart of accounts and asked in plain English.",
      /* Its own database: until a firm exists this workspace has simply not opened it. */
      status: ca
        ? `${ca.clients} client(s), ${ca.pendingReview} line(s) awaiting review`
        : "Separate ledger database — not opened yet",
    },
  ];

  return (
    <div className="stack">
      <PageHeader
        title={organization.name}
        description={`${organization.currency} · ${organization.timezone} · one workspace for all four apps`}
      >
        <Link className="btn btn-secondary" href="/settings/business">
          Business settings
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        {apps.map((app) => (
          <Link
            key={app.href}
            href={app.href}
            className="card"
            style={{ textDecoration: "none", color: "inherit" }}
          >
            <div className="card-header">
              <h2 className="card-title">{app.name}</h2>
              <Badge tone="muted">Open</Badge>
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {app.description}
            </p>
            <p className="subtle" style={{ margin: 0 }}>
              {app.status}
            </p>
          </Link>
        ))}
      </div>

      <Card
        title="Recent activity"
        description="Every app writes to one shared timeline. Counts come from stored records only."
      >
        {activities.length === 0 ? (
          <EmptyState
            title="Nothing has happened yet"
            description="Add a customer, create an invoice or send a review request to see activity here."
          />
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
                    <td>
                      <Badge tone="muted">{activity.source_app}</Badge>
                    </td>
                    <td>
                      {activity.title}
                      {activity.description ? (
                        <div className="subtle">{activity.description}</div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="What is not included yet">
        <ul className="muted" style={{ margin: 0, paddingLeft: "18px" }}>
          <li>AI review analysis and AI-written business claims — tables exist, no results are generated.</li>
          <li>WhatsApp, email and SMS delivery — review links are copyable local URLs only.</li>
          <li>Payment gateways, public review platform ingestion and cloud sync.</li>
        </ul>
      </Card>
    </div>
  );
}
