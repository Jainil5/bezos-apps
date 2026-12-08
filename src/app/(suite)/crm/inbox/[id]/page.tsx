import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrganization } from "@/server/session";
import {
  getConversation,
  listConversationNotes,
  listMessages,
} from "@/server/repositories/crm-comms";
import { getCustomer } from "@/server/repositories/shared";
import {
  addConversationNoteAction,
  addMessageAction,
  assignConversationAction,
  setConversationStatusAction,
} from "@/server/actions/crm";
import { formatDateTime } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ConversationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { organization, user } = await requireOrganization();
  const { id } = await params;
  const { notice, error } = feedback(await searchParams);
  const conversation = getConversation(organization.id, id);
  if (!conversation) notFound();

  const messages = listMessages(conversation.id);
  const notes = listConversationNotes(conversation.id);
  const customer = conversation.customer_id
    ? getCustomer(organization.id, conversation.customer_id)
    : null;
  const back = `/crm/inbox/${conversation.id}`;

  return (
    <div className="stack">
      <PageHeader
        title={conversation.subject ?? "Conversation"}
        description={`${conversation.channel} · ${customer ? customer.name : "no customer linked"}`}
      >
        <StatusBadge status={conversation.status} />
        <Link className="btn btn-secondary" href="/crm/inbox">
          Back to inbox
        </Link>
      </PageHeader>

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="Status and assignment">
          <form action={setConversationStatusAction} className="row">
            <input type="hidden" name="conversationId" value={conversation.id} />
            <input type="hidden" name="returnTo" value={back} />
            <select name="status" className="select" defaultValue={conversation.status} aria-label="Status">
              <option value="open">open</option>
              <option value="pending">pending</option>
              <option value="resolved">resolved</option>
            </select>
            <SubmitButton className="btn btn-secondary btn-sm">Save status</SubmitButton>
          </form>

          <form action={assignConversationAction} className="row" style={{ marginTop: "12px" }}>
            <input type="hidden" name="conversationId" value={conversation.id} />
            <input type="hidden" name="returnTo" value={back} />
            <select
              name="assignedUserId"
              className="select"
              defaultValue={conversation.assigned_user_id ?? ""}
              aria-label="Assigned to"
            >
              <option value="">Unassigned</option>
              <option value={user.id}>{user.display_name} (you)</option>
            </select>
            <SubmitButton className="btn btn-secondary btn-sm">Assign</SubmitButton>
          </form>
        </Card>

        <Card title="Add a message" description="Stored locally. Nothing is sent to any provider.">
          <form action={addMessageAction} className="stack">
            <input type="hidden" name="conversationId" value={conversation.id} />
            <input type="hidden" name="returnTo" value={back} />
            <div className="form-grid">
              <Field label="Direction" htmlFor="message-direction">
                <select id="message-direction" name="direction" className="select" defaultValue="outbound">
                  <option value="inbound">inbound</option>
                  <option value="outbound">outbound</option>
                </select>
              </Field>
              <Field label="Sender" htmlFor="message-sender">
                <input id="message-sender" name="sender" className="input" />
              </Field>
            </div>
            <Field label="Message" htmlFor="message-body">
              <textarea id="message-body" name="body" className="textarea" rows={3} required />
            </Field>
            <div className="row">
              <SubmitButton>Record message</SubmitButton>
            </div>
          </form>
        </Card>
      </div>

      <Card title="Messages">
        {messages.length === 0 ? (
          <EmptyState title="No messages yet" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Direction</th>
                  <th>Sender</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {messages.map((message) => (
                  <tr key={message.id}>
                    <td>{formatDateTime(message.sent_at, organization.timezone)}</td>
                    <td>{message.direction}</td>
                    <td>{message.sender ?? "—"}</td>
                    <td>{message.body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Internal notes" description="Notes are never shown to the customer.">
        {notes.length === 0 ? (
          <p className="muted">No internal notes.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {notes.map((note) => (
                  <tr key={note.id}>
                    <td>{formatDateTime(note.created_at, organization.timezone)}</td>
                    <td>{note.body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form action={addConversationNoteAction} className="row" style={{ marginTop: "12px" }}>
          <input type="hidden" name="conversationId" value={conversation.id} />
          <input type="hidden" name="returnTo" value={back} />
          <input
            name="body"
            className="input"
            style={{ maxWidth: "420px" }}
            placeholder="Internal note"
            required
            aria-label="Internal note"
          />
          <SubmitButton className="btn btn-secondary btn-sm">Add note</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
