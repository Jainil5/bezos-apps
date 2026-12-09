import { formatDate, formatDateTime } from "@/lib/date";
import { formatMoney } from "@/lib/money";

/**
 * CA Assist presentation helpers.
 *
 * The product is India-first: figures are read in lakh/crore grouping, timestamps are
 * stored in UTC but shown in IST, and confidence is a percentage the CA can argue with.
 * Keeping that in one file means a page never re-derives it.
 */

export const CA_TIME_ZONE = "Asia/Kolkata";

export function caMoney(minor: number, currency = "INR"): string {
  return formatMoney(minor, currency, "en-IN");
}

/** Statement dates are calendar dates, so shifting them across zones would be wrong. */
export function caDate(value: string | null | undefined): string {
  return formatDate(value, CA_TIME_ZONE);
}

export function caTimestamp(value: string | null | undefined): string {
  return formatDateTime(value, CA_TIME_ZONE);
}

/** Basis points to a readable percentage: 8250 -> "82.5%", 9900 -> "99%". */
export function caPercent(bps: number | null | undefined, digits = 1): string {
  if (bps === null || bps === undefined) return "—";
  const value = bps / 100;
  return `${Number.isInteger(value) ? value : value.toFixed(digits)}%`;
}

/** "2026-04" -> "Apr 2026", the label every cashflow table is grouped by. */
export function caMonthLabel(month: string | null | undefined): string {
  if (!month || month.length < 7) return "—";
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const index = Number(month.slice(5, 7)) - 1;
  return `${names[index] ?? month.slice(5, 7)} ${month.slice(0, 4)}`;
}

/** Financial year label for a date: April–March, the frame a CA closes books in. */
export function caFinancialYearLabel(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return "—";
  const start = month >= 4 ? year : year - 1;
  return `FY ${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}
