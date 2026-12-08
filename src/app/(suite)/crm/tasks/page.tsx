import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listCrmActivities, listDeals, listLeads, listTasks } from "@/server/repositories/crm";
import {
  getCompany,
  getCustomer,
  listCompanies,
  listCustomers,
  listOrganizationUsers,
} from "@/server/repositories/shared";
import {
  assignTaskAction,
  completeTaskAction,
  createTaskAction,
  logActivityAction,
} from "@/server/actions/crm";
import { formatDate, formatDateTime, todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

const DUE_VIEWS = ["all", "overdue", "today", "upcoming"] as const;
type DueView = (typeof DUE_VIEWS)[number];

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const status = query(params, "status") || "open";
  const assignee = query(params, "assignee");
  const dueParam = query(params, "due");
  const due: DueView = (DUE_VIEWS as readonly string[]).includes(dueParam)
    ? (dueParam as DueView)
    : "all";
  const today = todayDateString(organization.timezone);
  const dayStart = `${today}T00:00:00.000Z`;
  const dayEnd = `${today}T23:59:59.999Z`;

  const tasks = listTasks(organization.id, {
    status: status === "all" ? undefined : status,
    assignedUserId: assignee || undefined,
    dueBefore: due === "overdue" ? dayStart : due === "today" ? dayEnd : undefined,
    dueAfter: due === "today" ? dayStart : due === "upcoming" ? dayEnd : undefined,
  });
  const customers = listCustomers(organization.id, { limit: 500 });
  const leads = listLeads(organization.id);
  const deals = listDeals(organization.id);
  const companies = listCompanies(organization.id);
  const users = listOrganizationUsers(organization.id);
  const activities = listCrmActivities(organization.id, { limit: 25 });
  const userName = (userId: string | null) =>
    users.find((user) => user.id === userId)?.display_name ?? "Unassigned";

  const filterQuery = new URLSearchParams();
  if (status !== "open") filterQuery.set("status", status);
  if (assignee) filterQuery.set("assignee", assignee);
  if (due !== "all") filterQuery.set("due", due);
  const back = filterQuery.size > 0 ? `/crm/tasks?${filterQuery.toString()}` : "/crm/tasks";

  const viewHref = (value: DueView) => {
    const next = new URLSearchParams(filterQuery);
    if (value === "all") next.delete("due");
    else next.set("due", value);
    const search = next.toString();
    return search ? `/crm/tasks?${search}` : "/crm/tasks";
  };

  return (
    <div className="stack">
      <PageHeader
        title="Tasks & activities"
        description="Tasks can link to a contact, lead, company or deal. Activities are a manual log."
      />

      <Feedback notice={notice} error={error} />

      <div className="grid grid-2">
        <Card title="New task">
          <form action={createTaskAction} className="stack">
            <input type="hidden" name="returnTo" value={back} />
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
              <Field label="Assigned to" htmlFor="task-assignee">
                <select id="task-assignee" name="assignedUserId" className="select" defaultValue="">
                  <option value="">Unassigned</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.display_name}
                    </option>
                  ))}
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
              <Field label="Company" htmlFor="task-company">
                <select id="task-company" name="companyId" className="select" defaultValue="">
                  <option value="">None</option>
                  {companies.map((company) => (
                    <option key={company.id} value={company.id}>
                      {company.name}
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
            <input type="hidden" name="returnTo" value={back} />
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
          {due !== "all" ? <input type="hidden" name="due" value={due} /> : null}
          <select name="status" className="select" style={{ maxWidth: "180px" }} defaultValue={status} aria-label="Task status">
            <option value="open">open</option>
            <option value="completed">completed</option>
            <option value="all">all</option>
          </select>
          <select name="assignee" className="select" style={{ maxWidth: "220px" }} defaultValue={assignee} aria-label="Assignee">
            <option value="">Anyone</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.display_name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply
          </button>
          <Link className="btn btn-ghost btn-sm" href="/crm/tasks">
            Clear
          </Link>
        </form>
        <div className="row" style={{ marginTop: "12px" }}>
          {DUE_VIEWS.map((value) => (
            <Link
              key={value}
              className={`btn btn-sm ${due === value ? "btn-secondary" : "btn-ghost"}`}
              href={viewHref(value)}
            >
              {value === "all" ? "All dates" : value}
            </Link>
          ))}
        </div>
      </Card>

      <Card title={`Tasks (${tasks.length})`}>
        {tasks.length === 0 ? (
          <EmptyState title="No tasks" description="Add a task above, or clear the filters." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Linked to</th>
                  <th>Due</th>
                  <th>Priority</th>
                  <th>Assignee</th>
                  <th>Status</th>
                  <th>Actions</th>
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
                      ) : task.company_id ? (
                        <Link href={`/crm/companies/${task.company_id}`}>
                          {getCompany(organization.id, task.company_id)?.name ?? "Company"}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{formatDate(task.due_at, organization.timezone)}</td>
                    <td>{task.priority}</td>
                    <td>{userName(task.assigned_user_id)}</td>
                    <td>
                      <StatusBadge status={task.status} />
                      {task.outcome ? <div className="subtle">{task.outcome}</div> : null}
                    </td>
                    <td>
                      <details>
                        <summary className="btn btn-ghost btn-sm">Manage</summary>
                        <div className="stack" style={{ minWidth: "260px", paddingTop: "8px" }}>
                          <form action={assignTaskAction} className="row">
                            <input type="hidden" name="taskId" value={task.id} />
                            <input type="hidden" name="returnTo" value={back} />
                            <select
                              name="assignedUserId"
                              className="select"
                              defaultValue={task.assigned_user_id ?? ""}
                              aria-label="Assigned to"
                            >
                              <option value="">Unassigned</option>
                              {users.map((user) => (
                                <option key={user.id} value={user.id}>
                                  {user.display_name}
                                </option>
                              ))}
                            </select>
                            <SubmitButton className="btn btn-secondary btn-sm">Assign</SubmitButton>
                          </form>

                          {task.status === "open" ? (
                            <form action={completeTaskAction} className="row">
                              <input type="hidden" name="taskId" value={task.id} />
                              <input type="hidden" name="returnTo" value={back} />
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
                            <span className="muted">
                              Completed {formatDateTime(task.completed_at, organization.timezone)}
                            </span>
                          )}
                        </div>
                      </details>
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
