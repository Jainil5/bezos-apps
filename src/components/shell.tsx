import type { ReactNode } from "react";
import Link from "next/link";
import { signOutAction } from "@/server/actions/auth";
import type { AppSession } from "@/server/session";
import { AppSwitcher, SidebarNav } from "./nav";

export function AppShell({ session, children }: { session: AppSession; children: ReactNode }) {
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
          <div className="user-menu">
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
