import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  getCustomer,
  listCompanies,
  listCustomerActivities,
  listCustomers,
  listOrganizationUsers,
} from "@/server/repositories/shared";
import {
  getContactProfile,
  listCrmActivities,
  listCustomFieldDefinitions,
  listCustomFieldValues,
  listCustomerTags,
  listDeals,
  listTags,
  listTasks,
} from "@/server/repositories/crm";
import { listInvoices, listPayments } from "@/server/repositories/invoicer";
import { listReviewRequests, listSubmissions } from "@/server/repositories/reviews";
import {
  logActivityAction,
  setCustomerTagAction,
  setCustomFieldValueAction,
  updateContactProfileAction,
} from "@/server/actions/crm";
import { mergeCustomersAction, updateCustomerAction } from "@/server/actions/shared";
import { customerOutstandingMinor } from "@/server/services/invoicer";
import { effectiveInvoiceStatus } from "@/domain/document-math";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime, todayDateString } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { AttachmentsCard } from "@/components/attachments";
import {
  Badge,
  Card,
  EmptyState,
  Feedback,
  Field,
  PageHeader,
  Stat,
  Stars,
  StatusBadge,
} from "@/components/ui";

export const dynamic = "force-dynamic";

const LIFECYCLE_STAGES = ["prospect", "lead", "customer", "inactive"];
const CONTACT_STATUSES = ["active", "inactive", "blocked"];

function parseValue(valueJson: string | null): string {
  if (!valueJson) return "";
  try {
    const parsed = JSON.parse(valueJson) as unknown;
    if (parsed === null || parsed === undefined) return "";
    if (Array.isArray(parsed)) return parsed.join(", ");
    if (typeof parsed === "object") return JSON.stringify(parsed);
    return String(parsed);
  } catch {
    return valueJson;
  }
}

export default async function ContactDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const customer = getCustomer(organization.id, id);
  if (!customer) notFound();

  const today = todayDateString(organization.timezone);
  const profile = getContactProfile(organization.id, customer.id);
  const tags = listTags(organization.id);
  const customerTags = listCustomerTags(customer.id);
  const customFields = listCustomFieldDefinitions(organization.id, "customer");
  const customValues = listCustomFieldValues(organization.id, "customer", customer.id);
  const invoices = listInvoices(organization.id, { customerId: customer.id });
  const payments = listPayments(organization.id, { customerId: customer.id });
  const deals = listDeals(organization.id, { customerId: customer.id });
  const tasks = listTasks(organization.id, { customerId: customer.id });
  const requests = listReviewRequests(organization.id, { customerId: customer.id });
  const submissions = listSubmissions(organization.id, { customerId: customer.id });
  const activities = listCustomerActivities(organization.id, customer.id, 40);
  const crmActivities = listCrmActivities(organization.id, { customerId: customer.id, limit: 40 });
  const outstandingMinor = customerOutstandingMinor(organization.id, customer.id);
  const contacts = listCustomers(organization.id, { limit: 500 });
  const companies = listCompanies(organization.id);
  const owners = listOrganizationUsers(organization.id);
  const back = `/crm/contacts/${customer.id}`;

  return (
    <div className="stack">
      <PageHeader
        title={customer.name}
        description={[customer.email, customer.phone, customer.company_name]
          .filter(Boolean)
          .join(" · ") || "Shared customer record"}
      >
        <Link className="btn btn-secondary" href="/crm/contacts">
          All contacts
        </Link>
        <Link className="btn btn-secondary" href={`/invoicer/invoices/new`}>
          New invoice
        </Link>
        <Link className="btn btn-secondary" href="/reviews/requests">
          Request a review
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-4">
        <Stat label="Outstanding" value={formatMoney(outstandingMinor, organization.currency)} />
        <Stat label="Invoices" value={invoices.length} />
        <Stat label="Deals" value={deals.length} />
        <Stat label="Reviews" value={submissions.length} />
      </div>

      <div className="grid grid-2">
        <Card
          title="Contact details"
          description="Shared customer fields. Invoicer and Reviews AI read the same record."
        >
          <form action={updateCustomerAction} className="stack">
            <input type="hidden" name="customerId" value={customer.id} />
            <input type="hidden" name="returnTo" value={back} />
            <div className="form-grid">
              <Field label="Name" htmlFor="contact-name">
                <input id="contact-name" name="name" className="input" defaultValue={customer.name} required />
              </Field>
              <Field label="Email" htmlFor="contact-email">
                <input id="contact-email" name="email" type="email" className="input" defaultValue={customer.email ?? ""} />
              </Field>
              <Field label="Phone" htmlFor="contact-phone">
                <input id="contact-phone" name="phone" className="input" defaultValue={customer.phone ?? ""} />
              </Field>
              <Field label="Company" htmlFor="contact-company">
                <input id="contact-company" name="companyName" className="input" defaultValue={customer.company_name ?? ""} />
              </Field>
              <Field label="Link to company record" htmlFor="contact-company-link">
                <select id="contact-company-link" name="companyId" className="select" defaultValue={customer.company_id ?? ""}>
                  <option value="">None</option>
                  {companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Notes" htmlFor="contact-notes">
                <input id="contact-notes" name="notes" className="input" defaultValue={customer.notes ?? ""} />
              </Field>
            </div>
            <div className="row">
              <SubmitButton>Save contact</SubmitButton>
              {customer.company_id ? (
                <Link className="btn btn-ghost btn-sm" href={`/crm/companies/${customer.company_id}`}>
                  Open company
                </Link>
              ) : null}
            </div>
          </form>
        </Card>

        <Card title="Contact profile" description="CRM-only fields. The customer record itself is shared.">
          <form action={updateContactProfileAction} className="stack">
            <input type="hidden" name="customerId" value={customer.id} />
            <input type="hidden" name="returnTo" value={`/crm/contacts/${customer.id}`} />
            <div className="form-grid">
              <Field label="Owner" htmlFor="contact-owner">
                <select
                  id="contact-owner"
                  name="ownerUserId"
                  className="select"
                  defaultValue={profile?.owner_user_id ?? ""}
                >
                  <option value="">Unassigned</option>
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.display_name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Lifecycle stage" htmlFor="lifecycleStage">
                <select
                  id="lifecycleStage"
                  name="lifecycleStage"
                  className="select"
                  defaultValue={profile?.lifecycle_stage ?? "prospect"}
                >
                  {LIFECYCLE_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Status" htmlFor="contact-status">
                <select
                  id="contact-status"
                  name="status"
                  className="select"
                  defaultValue={profile?.status ?? "active"}
                >
                  {CONTACT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Source" htmlFor="contact-source">
                <input id="contact-source" name="source" className="input" defaultValue={profile?.source ?? ""} />
              </Field>
              <Field label="Source detail" htmlFor="sourceDetail">
                <input
                  id="sourceDetail"
                  name="sourceDetail"
                  className="input"
                  defaultValue={profile?.source_detail ?? ""}
                />
              </Field>
            </div>
            <p className="subtle">
              Last contacted: {formatDateTime(profile?.last_contacted_at, organization.timezone)}
            </p>
            <div className="row">
              <SubmitButton>Save profile</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Tags and custom fields">
          <div className="stack">
            <div>
              <h3 className="card-title">Tags</h3>
              {tags.length === 0 ? (
                <p className="muted">Create tags in CRM settings.</p>
              ) : (
                <div className="row">
                  {tags.map((tag) => {
                    const enabled = customerTags.some((item) => item.id === tag.id);
                    return (
                      <form action={setCustomerTagAction} key={tag.id}>
                        <input type="hidden" name="customerId" value={customer.id} />
                        <input type="hidden" name="returnTo" value={`/crm/contacts/${customer.id}`} />
                        <input type="hidden" name="tagId" value={tag.id} />
                        <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
                        <SubmitButton className={enabled ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm"}>
                          {enabled ? "✓ " : "+ "}
                          {tag.name}
                        </SubmitButton>
                      </form>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h3 className="card-title">Custom fields</h3>
              {customFields.length === 0 ? (
                <p className="muted">Define custom fields in CRM settings.</p>
              ) : (
                <div className="stack">
                  {customValues.map((entry) => (
                    <form action={setCustomFieldValueAction} className="row" key={entry.definition_id}>
                      <input type="hidden" name="definitionId" value={entry.definition_id} />
                      <input type="hidden" name="entityType" value="customer" />
                      <input type="hidden" name="entityId" value={customer.id} />
                      <input type="hidden" name="returnTo" value={`/crm/contacts/${customer.id}`} />
                      <input
                        name="value"
                        className="input"
                        style={{ maxWidth: "220px" }}
                        defaultValue={parseValue(entry.value_json)}
                        aria-label={entry.label}
                      />
                      <SubmitButton className="btn btn-secondary btn-sm">{entry.label}</SubmitButton>
                    </form>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card title="Invoices" description="Created in Invoicer on this shared record.">
        {invoices.length === 0 ? (
          <EmptyState title="No invoices" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Issued</th>
                  <th>Due</th>
                  <th className="num">Total</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link href={`/invoicer/invoices/${invoice.id}`}>{invoice.invoice_number}</Link>
                    </td>
                    <td>{formatDate(invoice.issue_date, organization.timezone)}</td>
                    <td>{formatDate(invoice.due_date, organization.timezone)}</td>
                    <td className="num">{formatMoney(invoice.total_minor, invoice.currency)}</td>
                    <td className="num">{formatMoney(invoice.balance_minor, invoice.currency)}</td>
                    <td>
                      <StatusBadge status={effectiveInvoiceStatus(invoice, today)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-2">
        <Card title="Payments">
          {payments.length === 0 ? (
            <EmptyState title="No payments recorded" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Method</th>
                    <th className="num">Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.id}>
                      <td>{formatDate(payment.payment_date, organization.timezone)}</td>
                      <td>{payment.method.replace("_", " ")}</td>
                      <td className="num">{formatMoney(payment.amount_minor, payment.currency)}</td>
                      <td>
                        <StatusBadge status={payment.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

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
                    <th>Priority</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr key={task.id}>
                      <td>{task.title}</td>
                      <td>{formatDate(task.due_at, organization.timezone)}</td>
                      <td>{task.priority}</td>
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

        <Card title="Reviews" description="Requests and submissions from Reviews AI.">
          {requests.length === 0 && submissions.length === 0 ? (
            <EmptyState title="No review activity" />
          ) : (
            <div className="stack">
              {submissions.length > 0 ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Submitted</th>
                        <th>Rating</th>
                        <th>Complaint</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((submission) => (
                        <tr key={submission.id}>
                          <td>
                            <Link href={`/reviews/inbox/${submission.id}`}>
                              {formatDate(submission.submitted_at, organization.timezone)}
                            </Link>
                          </td>
                          <td>
                            <Stars rating={submission.overall_rating} />
                          </td>
                          <td>
                            <StatusBadge status={submission.complaint_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {requests.length > 0 ? (
                <div className="row">
                  {requests.map((request) => (
                    <Badge key={request.id} tone="muted">
                      <Link href={`/reviews/requests/${request.id}`}>
                        {request.source} · {request.status}
                      </Link>
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </div>

      <Card title="Log an activity">
        <form action={logActivityAction} className="stack">
          <input type="hidden" name="customerId" value={customer.id} />
          <input type="hidden" name="returnTo" value={`/crm/contacts/${customer.id}`} />
          <div className="form-grid">
            <Field label="Type" htmlFor="activityType">
              <select id="activityType" name="activityType" className="select" defaultValue="call">
                <option value="call">call</option>
                <option value="meeting">meeting</option>
                <option value="note">note</option>
                <option value="email">email (recorded manually)</option>
              </select>
            </Field>
            <Field label="Subject" htmlFor="activity-subject">
              <input id="activity-subject" name="subject" className="input" required />
            </Field>
          </div>
          <Field label="Details" htmlFor="activity-body">
            <textarea id="activity-body" name="body" className="textarea" rows={3} />
          </Field>
          <div className="row">
            <SubmitButton className="btn btn-secondary">Log activity</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title="Timeline" description="Shared activity plus CRM notes, newest first.">
        {activities.length === 0 && crmActivities.length === 0 ? (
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
                {[
                  ...activities.map((activity) => ({
                    id: `act-${activity.id}`,
                    at: activity.occurred_at,
                    source: activity.source_app,
                    title: activity.title,
                    body: activity.description,
                  })),
                  ...crmActivities.map((activity) => ({
                    id: `crm-${activity.id}`,
                    at: activity.occurred_at,
                    source: `crm · ${activity.activity_type}`,
                    title: activity.subject,
                    body: activity.body,
                  })),
                ]
                  .sort((a, b) => (a.at < b.at ? 1 : -1))
                  .slice(0, 40)
                  .map((entry) => (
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

      <AttachmentsCard
        organizationId={organization.id}
        entityType="customer"
        entityId={customer.id}
        returnTo={back}
        timeZone={organization.timezone}
        idPrefix="contact"
      />

      <Card title="Merge duplicate" description="Move every app record to another contact and delete this one.">
        <form action={mergeCustomersAction} className="row">
          <input type="hidden" name="returnTo" value="/crm/contacts" />
          <input type="hidden" name="sourceId" value={customer.id} />
          <select name="targetId" className="select" style={{ maxWidth: "260px" }} aria-label="Record to keep">
            {contacts
              .filter((item) => item.id !== customer.id)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
          <SubmitButton className="btn btn-danger btn-sm">Merge into selected</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
