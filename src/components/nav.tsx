"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
  href: string;
  label: string;
  tag?: string;
}

const SUITE_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/settings/business", label: "Business settings" },
];

const INVOICER_NAV: NavItem[] = [
  { href: "/invoicer", label: "Overview" },
  { href: "/invoicer/invoices", label: "Invoices" },
  { href: "/invoicer/quotations", label: "Quotations" },
  { href: "/invoicer/customers", label: "Customers" },
  { href: "/invoicer/products", label: "Products & Services" },
  { href: "/invoicer/payments", label: "Payments" },
  { href: "/invoicer/reports", label: "Reports" },
  { href: "/invoicer/settings", label: "Settings" },
];

const CRM_NAV: NavItem[] = [
  { href: "/crm", label: "Overview" },
  { href: "/crm/contacts", label: "Contacts" },
  { href: "/crm/companies", label: "Companies" },
  { href: "/crm/leads", label: "Leads" },
  { href: "/crm/deals", label: "Deals & Pipeline" },
  { href: "/crm/inbox", label: "Inbox" },
  { href: "/crm/tasks", label: "Tasks & Activities" },
  { href: "/crm/campaigns", label: "Campaigns" },
  { href: "/crm/automations", label: "Automations" },
  { href: "/crm/reports", label: "Reports" },
  { href: "/crm/settings", label: "Settings" },
];

const REVIEWS_NAV: NavItem[] = [
  { href: "/reviews", label: "Overview" },
  { href: "/reviews/requests", label: "Review Requests" },
  { href: "/reviews/inbox", label: "Review Inbox" },
  { href: "/reviews/forms", label: "Forms & Questions" },
  { href: "/reviews/products", label: "Products & Services" },
  { href: "/reviews/customers", label: "Customers" },
  { href: "/reviews/insights", label: "AI Insights", tag: "Later" },
  { href: "/reviews/analytics", label: "Analytics & Reports" },
  { href: "/reviews/automations", label: "Automations" },
  { href: "/reviews/integrations", label: "Integrations", tag: "Later" },
  { href: "/reviews/settings", label: "Settings" },
];

const CA_NAV: NavItem[] = [
  { href: "/ca", label: "Overview" },
  { href: "/ca/clients", label: "Clients" },
  { href: "/ca/upload", label: "Statements" },
  { href: "/ca/transactions", label: "Ledger" },
  { href: "/ca/review", label: "Review queue" },
  { href: "/ca/categories", label: "Chart & rules" },
  { href: "/ca/analyze", label: "Analytics" },
  { href: "/ca/ask", label: "Ask AI" },
  { href: "/ca/reports", label: "Reports" },
  { href: "/ca/settings", label: "Firm settings" },
];

function activeApp(pathname: string): "suite" | "invoicer" | "crm" | "reviews" | "ca" {
  if (pathname.startsWith("/invoicer")) return "invoicer";
  if (pathname.startsWith("/crm")) return "crm";
  if (pathname.startsWith("/reviews")) return "reviews";
  if (pathname.startsWith("/ca")) return "ca";
  return "suite";
}

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/invoicer" || href === "/crm" || href === "/reviews" || href === "/ca" || href === "/dashboard") {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav() {
  const pathname = usePathname();
  const app = activeApp(pathname);
  const items =
    app === "invoicer"
      ? INVOICER_NAV
      : app === "crm"
        ? CRM_NAV
        : app === "reviews"
          ? REVIEWS_NAV
          : app === "ca"
            ? CA_NAV
            : SUITE_NAV;
  const groupLabel =
    app === "invoicer"
      ? "Invoicer"
      : app === "crm"
        ? "CRM"
        : app === "reviews"
          ? "Reviews AI"
          : app === "ca"
            ? "CA Assist"
            : "Suite";

  return (
    <nav aria-label={`${groupLabel} navigation`}>
      <div className="nav-group-label">{groupLabel}</div>
      <div className="nav-list">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="nav-link"
            aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
          >
            <span>{item.label}</span>
            {item.tag ? <span className="nav-tag">{item.tag}</span> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function AppSwitcher() {
  const pathname = usePathname();
  const app = activeApp(pathname);
  const links: { href: string; label: string; key: string }[] = [
    { href: "/dashboard", label: "Suite", key: "suite" },
    { href: "/invoicer", label: "Invoicer", key: "invoicer" },
    { href: "/crm", label: "CRM", key: "crm" },
    { href: "/reviews", label: "Reviews AI", key: "reviews" },
    { href: "/ca", label: "CA Assist", key: "ca" },
  ];
  return (
    <div className="app-switcher" role="navigation" aria-label="App switcher">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={app === link.key ? "page" : undefined}
        >
          {link.label}
        </Link>
      ))}
    </div>
  );
}
