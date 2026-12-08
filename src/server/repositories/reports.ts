import { getDb, type Db } from "@/server/db/connection";

const OPEN_STATUSES = "('issued','partially_paid','paid','overdue')";

export interface RevenueByCustomerRow {
  customer_id: string;
  customer_name: string;
  invoice_count: number;
  total_minor: number;
  paid_minor: number;
  balance_minor: number;
}

export interface RevenueByProductRow {
  product_service_id: string | null;
  description: string;
  quantity_milli: number;
  total_minor: number;
}

export interface TaxSummaryRow {
  tax_name: string | null;
  tax_rate_bps: number;
  taxable_minor: number;
  tax_minor: number;
}

export function sumInvoiced(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(total_minor), 0) AS total FROM invoices
       WHERE organization_id = ? AND status IN ${OPEN_STATUSES}
         AND issue_date >= ? AND issue_date <= ?`,
    )
    .get(organizationId, from, to) as { total: number };
  return row.total;
}

export function sumPayments(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount_minor), 0) AS total FROM invoice_payments
       WHERE organization_id = ? AND status = 'recorded'
         AND payment_date >= ? AND payment_date <= ?`,
    )
    .get(organizationId, from, to) as { total: number };
  return row.total;
}

export function revenueByCustomer(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): RevenueByCustomerRow[] {
  return db
    .prepare(
      `SELECT i.customer_id AS customer_id,
              c.name AS customer_name,
              COUNT(*) AS invoice_count,
              SUM(i.total_minor) AS total_minor,
              SUM(i.paid_minor) AS paid_minor,
              SUM(i.balance_minor) AS balance_minor
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       WHERE i.organization_id = ? AND i.status IN ${OPEN_STATUSES}
         AND i.issue_date >= ? AND i.issue_date <= ?
       GROUP BY i.customer_id, c.name
       ORDER BY total_minor DESC`,
    )
    .all(organizationId, from, to) as RevenueByCustomerRow[];
}

export function revenueByProduct(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): RevenueByProductRow[] {
  return db
    .prepare(
      `SELECT it.product_service_id AS product_service_id,
              it.description AS description,
              SUM(it.quantity_milli) AS quantity_milli,
              SUM(it.line_total_minor - it.tax_minor) AS total_minor
       FROM invoice_items it
       JOIN invoices i ON i.id = it.invoice_id
       WHERE i.organization_id = ? AND i.status IN ${OPEN_STATUSES}
         AND i.issue_date >= ? AND i.issue_date <= ?
       GROUP BY it.product_service_id, it.description
       ORDER BY total_minor DESC`,
    )
    .all(organizationId, from, to) as RevenueByProductRow[];
}

export function taxSummary(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): TaxSummaryRow[] {
  return db
    .prepare(
      `SELECT it.tax_name AS tax_name,
              it.tax_rate_bps AS tax_rate_bps,
              SUM(it.line_total_minor - it.tax_minor) AS taxable_minor,
              SUM(it.tax_minor) AS tax_minor
       FROM invoice_items it
       JOIN invoices i ON i.id = it.invoice_id
       WHERE i.organization_id = ? AND i.status IN ${OPEN_STATUSES}
         AND i.issue_date >= ? AND i.issue_date <= ?
       GROUP BY it.tax_name, it.tax_rate_bps
       ORDER BY tax_minor DESC`,
    )
    .all(organizationId, from, to) as TaxSummaryRow[];
}

/* ---------------------------------- CRM ---------------------------------- */

export function countContacts(organizationId: string, db: Db = getDb()): number {
  return (
    db
      .prepare("SELECT COUNT(*) AS c FROM customers WHERE organization_id = ?")
      .get(organizationId) as { c: number }
  ).c;
}

export function countLeadsCreated(
  organizationId: string,
  from: string,
  to: string,
  db: Db = getDb(),
): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM leads
         WHERE organization_id = ? AND created_at >= ? AND created_at <= ?`,
      )
      .get(organizationId, from, to) as { c: number }
  ).c;
}

export interface DealOutcomeSummary {
  status: string;
  deal_count: number;
  total_minor: number;
}

export function dealOutcomeSummary(
  organizationId: string,
  db: Db = getDb(),
): DealOutcomeSummary[] {
  return db
    .prepare(
      `SELECT status, COUNT(*) AS deal_count, COALESCE(SUM(value_minor), 0) AS total_minor
       FROM deals WHERE organization_id = ? GROUP BY status`,
    )
    .all(organizationId) as DealOutcomeSummary[];
}

export interface PipelineStageSummary {
  stage_id: string;
  stage_name: string;
  position: number;
  deal_count: number;
  total_minor: number;
}

export function pipelineSummary(
  organizationId: string,
  pipelineId: string,
  db: Db = getDb(),
): PipelineStageSummary[] {
  return db
    .prepare(
      `SELECT s.id AS stage_id, s.name AS stage_name, s.position AS position,
              COUNT(d.id) AS deal_count, COALESCE(SUM(d.value_minor), 0) AS total_minor
       FROM pipeline_stages s
       LEFT JOIN deals d ON d.stage_id = s.id AND d.organization_id = ?
       WHERE s.pipeline_id = ?
       GROUP BY s.id, s.name, s.position
       ORDER BY s.position`,
    )
    .all(organizationId, pipelineId) as PipelineStageSummary[];
}

/* -------------------------------- reviews -------------------------------- */

export interface RatingCount {
  rating: number;
  count: number;
}

export function overallRatingDistribution(
  organizationId: string,
  db: Db = getDb(),
): RatingCount[] {
  return db
    .prepare(
      `SELECT overall_rating AS rating, COUNT(*) AS count
       FROM review_submissions WHERE organization_id = ?
       GROUP BY overall_rating ORDER BY overall_rating DESC`,
    )
    .all(organizationId) as RatingCount[];
}

export interface EntityRatingSummary {
  entity_id: string | null;
  display_name: string;
  review_count: number;
  average_rating: number;
}

export function entityRatingSummary(
  organizationId: string,
  db: Db = getDb(),
): EntityRatingSummary[] {
  return db
    .prepare(
      `SELECT entity_id, display_name, COUNT(*) AS review_count,
              ROUND(AVG(rating), 2) AS average_rating
       FROM entity_reviews WHERE organization_id = ?
       GROUP BY entity_id, display_name
       ORDER BY average_rating DESC, review_count DESC`,
    )
    .all(organizationId) as EntityRatingSummary[];
}

export interface BranchRatingSummary {
  branch_id: string;
  branch_name: string;
  submission_count: number;
  average_rating: number;
}

export function branchRatingSummary(
  organizationId: string,
  db: Db = getDb(),
): BranchRatingSummary[] {
  return db
    .prepare(
      `SELECT b.id AS branch_id, b.name AS branch_name,
              COUNT(s.id) AS submission_count,
              ROUND(AVG(s.overall_rating), 2) AS average_rating
       FROM branches b
       JOIN review_requests r ON r.branch_id = b.id
       JOIN review_submissions s ON s.request_id = r.id
       WHERE b.organization_id = ?
       GROUP BY b.id, b.name
       ORDER BY average_rating DESC`,
    )
    .all(organizationId) as BranchRatingSummary[];
}

export interface ReviewsOverTimeRow {
  period: string;
  submission_count: number;
  average_rating: number;
}

export function reviewsOverTime(
  organizationId: string,
  db: Db = getDb(),
): ReviewsOverTimeRow[] {
  return db
    .prepare(
      `SELECT substr(submitted_at, 1, 7) AS period,
              COUNT(*) AS submission_count,
              ROUND(AVG(overall_rating), 2) AS average_rating
       FROM review_submissions WHERE organization_id = ?
       GROUP BY period ORDER BY period`,
    )
    .all(organizationId) as ReviewsOverTimeRow[];
}

export function countUnresolvedComplaints(organizationId: string, db: Db = getDb()): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM review_submissions
         WHERE organization_id = ? AND complaint_status IN ('open','in_progress')`,
      )
      .get(organizationId) as { c: number }
  ).c;
}
