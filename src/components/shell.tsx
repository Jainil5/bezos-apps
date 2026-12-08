import type { ReactNode } from "react";
import Link from "next/link";
import { signOutAction } from "@/server/actions/auth";
import { countNotifications } from "@/server/services/notifications";
import type { AppSession } from "@/server/session";
import { AppSwitcher, SidebarNav } from "./nav";

export function AppShell({ session, children }: { session: AppSession; children: ReactNode }) {
  const notificationCount = countNotifications(
    session.organization.id,
    session.organization.timezone,
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/dashboard" className="brand-mark">
          <span className="brand-dot">B</span>
          <span>Bezos Business Suite</span>
        </Link>
        <SidebarNav />
        <div style={{ marginTop: "auto" }} className="subtle">
          Local-first build. Data stays in this installation.
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <span className="business-name">{session.organization.name}</span>
            <AppSwitcher />
          </div>
          <form action="/search" method="get" className="topbar-search" role="search">
            <input
              type="search"
              name="q"
              className="input"
              placeholder="Search contacts, invoices, deals"
              aria-label="Search this business"
            />
            <button type="submit" className="btn btn-ghost btn-sm">
              Search
            </button>
          </form>
          <div className="user-menu">
            <Link className="notification-link" href="/notifications">
              Notifications
              {notificationCount > 0 ? (
                <span className="notification-count">{notificationCount}</span>
              ) : null}
            </Link>
            <span>{session.user.display_name}</span>
            <form action={signOutAction}>
              <button type="submit" className="btn btn-ghost btn-sm">
                Sign out
              </button>
            </form>
          </div>
        </header>
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
