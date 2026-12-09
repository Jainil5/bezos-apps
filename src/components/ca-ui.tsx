import Link from "next/link";
import type { ReactNode } from "react";
import { caDate, caMoney, caPercent } from "@/lib/ca-display";
import type { CategoryRow, TransactionRow } from "@/server/ca/repositories/ledger";
import type { ValidationReport } from "@/server/ca/services/validation";
import { Badge, EmptyState } from "./ui";

/**
 * Shared CA Assist pieces.
 *
 * The rule these components exist to enforce: nothing here invents a number. Amounts,
 * confidence and review status all come from stored rows, and every transaction table
 * carries the statement page/line the figure was read from, because "traceable to the
 * source line" is the claim the product makes.
 */

export function CaConfidence({ bps, thresholdBps }: { bps: number | null; thresholdBps: number }) {
  if (bps === null) return <span className="muted">none</span>;
  const pct = Math.round(bps / 100);
  const tone = bps < thresholdBps ? "meter-bad" : bps < 9000 ? "meter-warn" : "";
  return (
    <span className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
      <span className="meter" aria-hidden="true">
        <span className={`meter-fill ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="mono">{caPercent(bps, 0)}</span>
    </span>
  );
}

export function CaCategoryCell({
  row,
  categories,
}: {
  row: TransactionRow;
  categories: Map<string, CategoryRow>;
}) {
  const parent = row.category_id ? categories.get(row.category_id) : undefined;
  const sub = row.sub_category_id ? categories.get(row.sub_category_id) : undefined;
  if (!parent) {
    return row.is_transfer === 1 ? <Badge tone="muted">Transfer</Badge> : <Badge tone="warning">Unclassified</Badge>;
  }
  return (
    <span>
      <Link href={`/ca/transactions?categoryId=${parent.id}`}>{parent.name}</Link>
      {sub && sub.id !== parent.id ? <span className="muted"> › {sub.name}</span> : null}
    </span>
  );
}

const REVIEW_TONE: Record<string, "success" | "warning" | "danger" | "muted" | "default"> = {
  auto: "success",
  reviewed: "default",
  pending: "warning",
  flagged: "danger",
};

export function CaReviewBadge({ status }: { status: string }) {
  return <Badge tone={REVIEW_TONE[status] ?? "default"}>{status}</Badge>;
}

/**
 * One transaction table for the ledger, the review queue and a client's history.
 * `actions` is what differs per screen — the review page passes a form, the ledger passes
 * nothing but a link back to the same row.
 */
export function CaTxTable({
  rows,
  currency,
  categories,
  thresholdBps,
  emptyLabel = "No transactions match these filters.",
  actions,
  clients,
}: {
  rows: TransactionRow[];
  currency: string;
  categories: Map<string, CategoryRow>;
  thresholdBps: number;
  emptyLabel?: string;
  actions?: (row: TransactionRow) => ReactNode;
  clients?: Map<string, string>;
}) {
  if (rows.length === 0) return <EmptyState title="Nothing to show" description={emptyLabel} />;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Narration</th>
            {clients ? <th>Client</th> : null}
            <th>Category</th>
            <th className="num">Money out</th>
            <th className="num">Money in</th>
            <th>Confidence</th>
            <th>Review</th>
            <th>Source</th>
            {actions ? <th>Action</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="nowrap">{caDate(row.posted_on)}</td>
              <td>
                <div>{row.narration || <span className="muted">no narration</span>}</div>
                <div className="subtle">
                  {row.merchant ?? "—"}
                  {row.reference ? ` · ${row.reference}` : ""}
                  {row.is_transfer === 1 ? " · own-account transfer" : ""}
                </div>
              </td>
              {clients ? (
                <td>
                  <Link href={`/ca/clients/${row.client_id}`}>{clients.get(row.client_id) ?? "—"}</Link>
                </td>
              ) : null}
              <td>
                <CaCategoryCell row={row} categories={categories} />
              </td>
              <td className="num">{row.debit_minor ? caMoney(row.debit_minor, currency) : "—"}</td>
              <td className="num">{row.credit_minor ? caMoney(row.credit_minor, currency) : "—"}</td>
              <td>
                <CaConfidence bps={row.confidence_bps} thresholdBps={thresholdBps} />
              </td>
              <td>
                <CaReviewBadge status={row.review_status} />
                <div className="subtle">{row.categorised_by.replace(/_/g, " ")}</div>
              </td>
              <td className="subtle">
                <Link href={`/ca/upload?statementId=${row.statement_id}`}>statement</Link>
                {" · "}p{row.source_page ?? "?"} L{row.source_line ?? "?"}
              </td>
              {actions ? <td>{actions(row)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The balance-validation verdict, shown exactly as the validator wrote it. A statement is
 * not "complete" until this says passed, so the failure text has to be readable.
 */
export function CaValidation({ report, compact = false }: { report: ValidationReport; compact?: boolean }) {
  const errors = report.issues.filter((issue) => issue.severity === "error");
  const warnings = report.issues.filter((issue) => issue.severity === "warning");
  const shown = compact ? [...errors, ...warnings].slice(0, 3) : [...errors, ...warnings];
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="evidence">
        <span>
          Opening <b>{caMoney(report.openingBalanceMinor, report.currency)}</b>
        </span>
        <span>
          Credits <b>{caMoney(report.sumCreditMinor, report.currency)}</b>
        </span>
        <span>
          Debits <b>{caMoney(report.sumDebitMinor, report.currency)}</b>
        </span>
        <span>
          Computed closing <b>{caMoney(report.computedClosingBalanceMinor, report.currency)}</b>
        </span>
        <span>
          Printed closing <b>{caMoney(report.closingBalanceMinor, report.currency)}</b>
        </span>
        <span>
          Difference <b>{caMoney(report.driftMinor, report.currency)}</b>
        </span>
      </div>

      <div className="tag-list">
        {report.checks.map((check) => (
          <Badge key={check.code} tone={check.passed ? (check.detail === "ok" ? "success" : "muted") : "danger"}>
            {check.label}: {check.detail}
          </Badge>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="muted">
          {report.lineCount} line{report.lineCount === 1 ? "" : "s"} checked; the printed balances and the lines agree.
        </p>
      ) : (
        <ul className="stack" style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
          {shown.map((issue, index) => (
            <li key={`${issue.code}-${index}`}>
              <Badge tone={issue.severity === "error" ? "danger" : "warning"}>{issue.code}</Badge>{" "}
              {issue.message}
              {issue.sourceLine !== undefined ? (
                <span className="subtle"> · line {issue.sourceLine}</span>
              ) : null}
            </li>
          ))}
          {shown.length < errors.length + warnings.length ? (
            <li className="muted">
              {errors.length + warnings.length - shown.length} more finding(s) on the statement page.
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
