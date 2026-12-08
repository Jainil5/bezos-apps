import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="page-actions">{children}</div> : null}
    </header>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card">
      {title || actions ? (
        <div className="card-header">
          <div>
            {title ? <h2 className="card-title">{title}</h2> : null}
            {description ? <p className="card-description">{description}</p> : null}
          </div>
          {actions ? <div className="row">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {children}
    </div>
  );
}

export type BadgeTone = "default" | "success" | "warning" | "danger" | "muted";

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: BadgeTone }) {
  const toneClass = tone === "default" ? "" : ` badge-${tone}`;
  return <span className={`badge${toneClass}`}>{children}</span>;
}

export function Feedback({ notice, error }: { notice?: string | null; error?: string | null }) {
  if (error) {
    return (
      <p className="notice notice-error" role="alert">
        {error}
      </p>
    );
  }
  if (notice) {
    return (
      <p className="notice notice-success" role="status">
        {notice}
      </p>
    );
  }
  return null;
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export function Stars({ rating }: { rating: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="stars" aria-label={`${rating} out of 5`}>
      {"★".repeat(rounded)}
      <span className="subtle">{"★".repeat(5 - rounded)}</span>
    </span>
  );
}

export function statusTone(status: string): BadgeTone {
  switch (status) {
    case "paid":
    case "accepted":
    case "submitted":
    case "won":
    case "resolved":
    case "success":
    case "converted":
      return "success";
    case "overdue":
    case "cancelled":
    case "lost":
    case "rejected":
    case "revoked":
    case "error":
    case "expired":
      return "danger";
    case "partially_paid":
    case "pending":
    case "in_progress":
    case "open":
    case "opened":
    case "sent":
    case "issued":
      return "warning";
    case "draft":
    case "skipped":
    case "new":
      return "muted";
    default:
      return "default";
  }
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{status.replace(/_/g, " ")}</Badge>;
}
