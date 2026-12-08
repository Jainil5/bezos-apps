import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listCrmActivities, listDeals, listLeads, listTasks } from "@/server/repositories/crm";
import { getCustomer, listCustomers } from "@/server/repositories/shared";
import { completeTaskAction, createTaskAction, logActivityAction } from "@/server/actions/crm";
import { formatDate, formatDateTime, todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "open";
  const today = todayDateString(organization.timezone);

  const tasks = listTasks(organization.id, { status: status === "all" ? undefined : status });
  const customers = listCustomers(organization.id, { limit: 500 });
  const leads = listLeads(organization.id);
  const deals = listDeals(organization.id);
  const activities = listCrmActivities(organization.id, { limit: 25 });

  return (
    <div className="stack">
      <PageHeader
        title="Tasks & activities"
        description="Tasks can link to a contact, lead or deal. Activities are a manual log."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="New task">
          <form action={createTaskAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/tasks" />
            <div className="form-grid">
              <Field label="Title" htmlFor="task-title">
                <input id="task-title" name="title" className="input" required />
              </Field>
              <Field label="Type" htmlFor="task-type">
                <select id="task-type" name="taskType" className="select" defaultValue="follow_up">
                  <option value="follow_up">follow up</option>
                  <option value="call">call</option>
                  <option value="meeting">meeting</option>
                  <option value="todo">to-do</option>
                </select>
              </Field>
              <Field label="Due date" htmlFor="task-due">
                <input id="task-due" name="dueDate" type="date" className="input" defaultValue={today} />
              </Field>
              <Field label="Priority" htmlFor="task-priority">
                <select id="task-priority" name="priority" className="select" defaultValue="medium">
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                </select>
              </Field>
              <Field label="Customer" htmlFor="task-customer">
                <select id="task-customer" name="customerId" className="select" defaultValue="">
                  <option value="">None</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Lead" htmlFor="task-lead">
                <select id="task-lead" name="leadId" className="select" defaultValue="">
                  <option value="">None</option>
                  {leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Deal" htmlFor="task-deal">
                <select id="task-deal" name="dealId" className="select" defaultValue="">
                  <option value="">None</option>
                  {deals.map((deal) => (
                    <option key={deal.id} value={deal.id}>
                      {deal.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Description" htmlFor="task-description">
              <textarea id="task-description" name="description" className="textarea" rows={2} />
            </Field>
            <div className="row">
              <SubmitButton>Add task</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Log an activity">
          <form action={logActivityAction} className="stack">
            <input type="hidden" name="returnTo" value="/crm/tasks" />
            <div className="form-grid">
              <Field label="Type" htmlFor="activity-type">
                <select id="activity-type" name="activityType" className="select" defaultValue="call">
                  <option value="call">call</option>
                  <option value="meeting">meeting</option>
                  <option value="note">note</option>
                  <option value="email">email (recorded)</option>
                </select>
              </Field>
              <Field label="Subject" htmlFor="activity-subject">
                <input id="activity-subject" name="subject" className="input" required />
              </Field>
              <Field label="Customer" htmlFor="activity-customer">
                <select id="activity-customer" name="customerId" className="select" defaultValue="">
                  <option value="">None</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Deal" htmlFor="activity-deal">
                <select id="activity-deal" name="dealId" className="select" defaultValue="">
                  <option value="">None</option>
                  {deals.map((deal) => (
                    <option key={deal.id} value={deal.id}>
                      {deal.title}
                    </option>
                  ))}
                </select>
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
      </div>

      <Card title="Filters">
        <form method="get" className="row">
          <select name="status" className="select" style={{ maxWidth: "180px" }} defaultValue={status} aria-label="Task status">
            <option value="open">open</option>
            <option value="completed">completed</option>
            <option value="all">all</option>
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
        </form>
      </Card>

      <Card title={`Tasks (${tasks.length})`}>
        {tasks.length === 0 ? (
          <EmptyState title="No tasks" description="Add a task above." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Linked to</th>
                  <th>Due</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Complete</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      {task.title}
                      {task.description ? <div className="subtle">{task.description}</div> : null}
                    </td>
                    <td>
                      {task.customer_id ? (
                        <Link href={`/crm/contacts/${task.customer_id}`}>
                          {getCustomer(organization.id, task.customer_id)?.name ?? "Customer"}
                        </Link>
                      ) : task.deal_id ? (
                        <Link href={`/crm/deals/${task.deal_id}`}>Deal</Link>
                      ) : task.lead_id ? (
                        <span>Lead</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{formatDate(task.due_at, organization.timezone)}</td>
                    <td>{task.priority}</td>
                    <td>
                      <StatusBadge status={task.status} />
                      {task.outcome ? <div className="subtle">{task.outcome}</div> : null}
                    </td>
                    <td>
                      {task.status === "open" ? (
                        <form action={completeTaskAction} className="row">
                          <input type="hidden" name="taskId" value={task.id} />
                          <input type="hidden" name="returnTo" value="/crm/tasks" />
                          <input
                            name="outcome"
                            className="input"
                            style={{ maxWidth: "160px" }}
                            placeholder="Outcome"
                            aria-label="Outcome"
                          />
                          <SubmitButton className="btn btn-secondary btn-sm">Complete</SubmitButton>
                        </form>
                      ) : (
                        <span className="muted">{formatDateTime(task.completed_at, organization.timezone)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent activities">
        {activities.length === 0 ? (
          <EmptyState title="No activities logged" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Subject</th>
                </tr>
              </thead>
              <tbody>
                {activities.map((activity) => (
                  <tr key={activity.id}>
                    <td>{formatDateTime(activity.occurred_at, organization.timezone)}</td>
                    <td>{activity.activity_type}</td>
                    <td>
                      {activity.subject}
                      {activity.body ? <div className="subtle">{activity.body}</div> : null}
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
