import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listConversations } from "@/server/repositories/crm-comms";
import { getCustomer, listCustomers } from "@/server/repositories/shared";
import { startConversationAction } from "@/server/actions/crm";
import { formatDateTime } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const CHANNELS = [
  { value: "manual", label: "manual note" },
  { value: "phone", label: "phone call (recorded)" },
  { value: "in_person", label: "in person (recorded)" },
  { value: "email", label: "email (recorded)" },
  { value: "whatsapp", label: "WhatsApp (recorded)" },
];

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "all";

  const conversations = listConversations(organization.id, {
    status: status === "all" ? undefined : status,
  });
  const customers = listCustomers(organization.id, { limit: 500 });

  return (
    <div className="stack">
      <PageHeader
        title="Inbox"
        description="A local record of conversations. Nothing is connected to WhatsApp, email or SMS."
      />

      <Feedback notice={notice} error={error} />

      <Card title="Record a conversation">
        <form action={startConversationAction} className="stack">
          <input type="hidden" name="returnTo" value="/crm/inbox" />
          <div className="form-grid">
            <Field label="Customer" htmlFor="conversation-customer">
              <select id="conversation-customer" name="customerId" className="select" defaultValue="">
                <option value="">No customer</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Channel" htmlFor="conversation-channel">
              <select id="conversation-channel" name="channel" className="select" defaultValue="manual">
                {CHANNELS.map((channel) => (
                  <option key={channel.value} value={channel.value}>
                    {channel.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Subject" htmlFor="conversation-subject">
              <input id="conversation-subject" name="subject" className="input" />
            </Field>
            <Field label="Direction" htmlFor="conversation-direction">
              <select id="conversation-direction" name="direction" className="select" defaultValue="inbound">
                <option value="inbound">inbound</option>
                <option value="outbound">outbound</option>
              </select>
            </Field>
            <Field label="Sender" htmlFor="conversation-sender">
              <input id="conversation-sender" name="sender" className="input" />
            </Field>
          </div>
          <Field label="First message" htmlFor="conversation-body">
            <textarea id="conversation-body" name="body" className="textarea" rows={3} />
          </Field>
          <div className="row">
            <SubmitButton>Record conversation</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title="Filters">
        <form method="get" className="row">
          <select name="status" className="select" style={{ maxWidth: "180px" }} defaultValue={status} aria-label="Status">
            <option value="all">all</option>
            <option value="open">open</option>
            <option value="pending">pending</option>
            <option value="resolved">resolved</option>
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          <Link className="btn btn-ghost btn-sm" href="/crm/inbox">
            Clear
          </Link>
        </form>
      </Card>

      <Card title={`Conversations (${conversations.length})`}>
        {conversations.length === 0 ? (
          <EmptyState title="No conversations" description="Record one above." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Customer</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Last message</th>
                </tr>
              </thead>
              <tbody>
                {conversations.map((conversation) => (
                  <tr key={conversation.id}>
                    <td>
                      <Link href={`/crm/inbox/${conversation.id}`}>
                        {conversation.subject ?? "Conversation"}
                      </Link>
                    </td>
                    <td>
                      {conversation.customer_id
                        ? getCustomer(organization.id, conversation.customer_id)?.name ?? "—"
                        : "—"}
                    </td>
                    <td>{conversation.channel}</td>
                    <td>
                      <StatusBadge status={conversation.status} />
                    </td>
                    <td>{formatDateTime(conversation.last_message_at ?? conversation.created_at, organization.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Coming later">
        <p className="muted">
          Two-way sync with WhatsApp, email and SMS is not part of this release. Messages you add
          here are stored locally and are never delivered.
        </p>
      </Card>
    </div>
  );
}
