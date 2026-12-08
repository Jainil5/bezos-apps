import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import { getCompanyDetail } from "@/server/services/companies";
import { updateCompanyAction } from "@/server/actions/shared";
import { formatDate, formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/money";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { AttachmentsCard } from "@/components/attachments";
import {
  Card,
  EmptyState,
  Feedback,
  Field,
  PageHeader,
  Stat,
  StatusBadge,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const detail = getCompanyDetail(organization.id, id);
  if (!detail) notFound();

  const { company, contacts, deals, leads, tasks, activities } = detail;
  const back = `/crm/companies/${company.id}`;
  const openDealValue = deals
    .filter((deal) => deal.status === "open")
    .reduce((sum, deal) => sum + deal.value_minor, 0);

  return (
    <div className="stack">
      <PageHeader
        title={company.name}
        description={[company.industry, company.website, company.email, company.phone]
          .filter(Boolean)
          .join(" · ") || "Company record"}
      >
        <Link className="btn btn-secondary" href="/crm/companies">
          All companies
        </Link>
        <Link className="btn btn-secondary" href={`/crm/contacts?company=${company.id}`}>
          Contacts
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Contacts" value={contacts.length} />
        <Stat label="Open deals" value={deals.filter((deal) => deal.status === "open").length} />
        <Stat label="Open pipeline" value={formatMoney(openDealValue, organization.currency)} />
        <Stat label="Leads" value={leads.length} />
      </div>

      <div className="grid grid-2">
        <Card title="Company details">
          <form action={updateCompanyAction} className="stack">
            <input type="hidden" name="companyId" value={company.id} />
            <input type="hidden" name="returnTo" value={back} />
            <div className="form-grid">
              <Field label="Name" htmlFor="company-detail-name">
                <input id="company-detail-name" name="name" className="input" defaultValue={company.name} required />
              </Field>
              <Field label="Website" htmlFor="company-detail-website">
                <input id="company-detail-website" name="website" className="input" defaultValue={company.website ?? ""} />
              </Field>
              <Field label="Industry" htmlFor="company-detail-industry">
                <input id="company-detail-industry" name="industry" className="input" defaultValue={company.industry ?? ""} />
              </Field>
              <Field label="Phone" htmlFor="company-detail-phone">
                <input id="company-detail-phone" name="phone" className="input" defaultValue={company.phone ?? ""} />
              </Field>
              <Field label="Email" htmlFor="company-detail-email">
                <input id="company-detail-email" name="email" type="email" className="input" defaultValue={company.email ?? ""} />
              </Field>
              <Field label="Address" htmlFor="company-detail-address">
                <input id="company-detail-address" name="address" className="input" defaultValue={company.address ?? ""} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="company-detail-notes">
              <input id="company-detail-notes" name="notes" className="input" defaultValue={company.notes ?? ""} />
            </Field>
            <div className="row">
              <SubmitButton>Save company</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Contacts" description="Shared customer records linked to this company.">
          {contacts.length === 0 ? (
            <EmptyState
              title="No contacts linked"
              description="Link a contact to this company from the contact profile."
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                  </tr>
                </thead>
                <tbody>
                  {contacts.map((contact) => (
                    <tr key={contact.id}>
                      <td>
                        <Link href={`/crm/contacts/${contact.id}`}>{contact.name}</Link>
                      </td>
                      <td>{contact.email ?? "—"}</td>
                      <td>{contact.phone ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Deals">
          {deals.length === 0 ? (
            <EmptyState title="No deals" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Deal</th>
                    <th className="num">Value</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {deals.map((deal) => (
                    <tr key={deal.id}>
                      <td>
                        <Link href={`/crm/deals/${deal.id}`}>{deal.title}</Link>
                      </td>
                      <td className="num">{formatMoney(deal.value_minor, deal.currency)}</td>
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

        <Card title="Leads">
          {leads.length === 0 ? (
            <EmptyState title="No leads" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Status</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => (
                    <tr key={lead.id}>
                      <td>
                        <Link href={`/crm/leads?company=${company.id}`}>{lead.name}</Link>
                      </td>
                      <td>
                        <StatusBadge status={lead.status} />
                      </td>
                      <td>{formatDateTime(lead.created_at, organization.timezone)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Tasks">
          {tasks.length === 0 ? (
            <EmptyState title="No tasks" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Due</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr key={task.id}>
                      <td>{task.title}</td>
                      <td>{formatDate(task.due_at, organization.timezone)}</td>
                      <td>
                        <StatusBadge status={task.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Recent activity" description="Timeline of the contacts that belong to this company.">
          {activities.length === 0 ? (
            <EmptyState title="No activity yet" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Source</th>
                    <th>Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {activities.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDateTime(entry.at, organization.timezone)}</td>
                      <td>{entry.source}</td>
                      <td>
                        {entry.title}
                        {entry.body ? <div className="subtle">{entry.body}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <AttachmentsCard
        organizationId={organization.id}
        entityType="company"
        entityId={company.id}
        returnTo={back}
        timeZone={organization.timezone}
        idPrefix="company"
      />
    </div>
  );
}
