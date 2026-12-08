import { getDb, type Db } from "@/server/db/connection";
import { todayDateString } from "@/lib/date";
import { formatMoney } from "@/lib/money";
import { effectiveInvoiceStatus } from "@/domain/document-math";

export type NotificationKind =
  | "invoice_overdue"
  | "task_overdue"
  | "task_due_today"
  | "complaint_open"
  | "review_awaiting";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  severity: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href: string;
  at: string | null;
}

interface OverdueInvoiceRow {
  id: string;
  invoice_number: string;
  due_date: string | null;
  currency: string;
  balance_minor: number;
  total_minor: number;
  paid_minor: number;
  status: string;
  customer_name: string | null;
}

interface TaskRow {
  id: string;
  title: string;
  due_at: string | null;
  priority: string;
}

interface ComplaintRow {
  id: string;
  overall_rating: number;
  submitted_at: string;
  customer_name: string | null;
}

interface AwaitingReviewRow {
  id: string;
  status: string;
  created_at: string;
  customer_name: string | null;
}

/**
 * Notifications are derived from stored records every time they are read.
 * Nothing is queued, pushed or emailed, and no notification is ever invented
 * for something the database does not contain.
 */
export function listNotifications(
  organizationId: string,
  timeZone: string,
  db: Db = getDb(),
): AppNotification[] {
  const today = todayDateString(timeZone);
  const notifications: AppNotification[] = [];

  const invoices = db
    .prepare(
      `SELECT i.id AS id, i.invoice_number AS invoice_number, i.due_date AS due_date,
              i.currency AS currency, i.balance_minor AS balance_minor,
              i.total_minor AS total_minor, i.paid_minor AS paid_minor, i.status AS status,
              c.name AS customer_name
       FROM invoices i
       LEFT JOIN customers c ON c.id = i.customer_id
       WHERE i.organization_id = ? AND i.balance_minor > 0
         AND i.status NOT IN ('draft','cancelled','void')
       ORDER BY i.due_date ASC`,
    )
    .all(organizationId) as OverdueInvoiceRow[];

  for (const invoice of invoices) {
    if (effectiveInvoiceStatus(invoice, today) !== "overdue") continue;
    notifications.push({
      id: `invoice-${invoice.id}`,
      kind: "invoice_overdue",
      severity: "danger",
      title: `Invoice ${invoice.invoice_number} is overdue`,
      detail: `${invoice.customer_name ?? "Customer"} · ${formatMoney(invoice.balance_minor, invoice.currency)} outstanding · due ${invoice.due_date ?? "—"}`,
      href: `/invoicer/invoices/${invoice.id}`,
      at: invoice.due_date,
    });
  }

  const tasks = db
    .prepare(
      `SELECT id, title, due_at, priority FROM tasks
       WHERE organization_id = ? AND status = 'open' AND due_at IS NOT NULL
       ORDER BY due_at ASC LIMIT 100`,
    )
    .all(organizationId) as TaskRow[];

  for (const task of tasks) {
    const dueDate = task.due_at?.slice(0, 10) ?? "";
    if (dueDate === "") continue;
    if (dueDate < today) {
      notifications.push({
        id: `task-overdue-${task.id}`,
        kind: "task_overdue",
        severity: "danger",
        title: `Task overdue: ${task.title}`,
        detail: `Due ${dueDate} · ${task.priority} priority`,
        href: "/crm/tasks?due=overdue",
        at: task.due_at,
      });
    } else if (dueDate === today) {
      notifications.push({
        id: `task-today-${task.id}`,
        kind: "task_due_today",
        severity: "warning",
        title: `Task due today: ${task.title}`,
        detail: `${task.priority} priority`,
        href: "/crm/tasks?due=today",
        at: task.due_at,
      });
    }
  }

  const complaints = db
    .prepare(
      `SELECT s.id AS id, s.overall_rating AS overall_rating, s.submitted_at AS submitted_at,
              c.name AS customer_name
       FROM review_submissions s
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.organization_id = ? AND s.complaint_status IN ('open','in_progress')
       ORDER BY s.submitted_at DESC LIMIT 50`,
    )
    .all(organizationId) as ComplaintRow[];

  for (const complaint of complaints) {
    notifications.push({
      id: `complaint-${complaint.id}`,
      kind: "complaint_open",
      severity: "danger",
      title: `Open complaint from ${complaint.customer_name ?? "a customer"}`,
      detail: `Rated ${complaint.overall_rating} out of 5`,
      href: `/reviews/inbox/${complaint.id}`,
      at: complaint.submitted_at,
    });
  }

  const awaiting = db
    .prepare(
      `SELECT r.id AS id, r.status AS status, r.created_at AS created_at, c.name AS customer_name
       FROM review_requests r
       LEFT JOIN customers c ON c.id = r.customer_id
       WHERE r.organization_id = ? AND r.status IN ('link_created','opened')
         AND (r.expires_at IS NULL OR r.expires_at > ?)
       ORDER BY r.created_at DESC LIMIT 50`,
    )
    .all(organizationId, new Date().toISOString()) as AwaitingReviewRow[];

  for (const request of awaiting) {
    notifications.push({
      id: `review-${request.id}`,
      kind: "review_awaiting",
      severity: "info",
      title: `Review request awaiting a response`,
      detail: `${request.customer_name ?? "Customer"} · link ${request.status === "opened" ? "opened, not submitted" : "created, not opened"}`,
      href: `/reviews/requests/${request.id}`,
      at: request.created_at,
    });
  }

  return notifications;
}

export function countNotifications(
  organizationId: string,
  timeZone: string,
  db: Db = getDb(),
): number {
  return listNotifications(organizationId, timeZone, db).length;
}
