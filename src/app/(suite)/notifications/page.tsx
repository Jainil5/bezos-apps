import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listNotifications } from "@/server/services/notifications";
import { formatDateTime } from "@/lib/date";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const { organization } = await requireOrganization();
  const notifications = listNotifications(organization.id, organization.timezone);

  return (
    <div className="stack">
      <PageHeader
        title="Notifications"
        description="Derived from your stored records every time this page loads. Nothing is queued, emailed or pushed."
      />

      <Card title={`Needs attention (${notifications.length})`}>
        {notifications.length === 0 ? (
          <EmptyState
            title="Nothing needs attention"
            description="Overdue invoices, overdue or due-today tasks, open complaints and unanswered review requests appear here."
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>What</th>
                  <th>Detail</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {notifications.map((notification) => (
                  <tr key={notification.id}>
                    <td>
                      <Badge tone={notification.severity === "info" ? "default" : notification.severity}>
                        {notification.severity}
                      </Badge>
                    </td>
                    <td>
                      <Link href={notification.href}>{notification.title}</Link>
                    </td>
                    <td>{notification.detail}</td>
                    <td>{formatDateTime(notification.at, organization.timezone)}</td>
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
