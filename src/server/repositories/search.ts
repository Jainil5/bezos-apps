import { getDb, type Db } from "@/server/db/connection";

/**
 * Cross-app search. Every query is scoped to one organization and returns a
 * small, typed result set; the UI never writes SQL.
 */
export interface SearchHit {
  kind: "customer" | "company" | "product" | "invoice" | "quotation" | "deal" | "lead" | "task" | "conversation" | "review_request";
  id: string;
  title: string;
  detail: string | null;
  href: string;
}

interface HitRow {
  id: string;
  title: string;
  detail: string | null;
}

function like(value: string): string {
  return `%${value}%`;
}

function queryHits(
  db: Db,
  sql: string,
  params: unknown[],
  kind: SearchHit["kind"],
  href: (id: string) => string,
): SearchHit[] {
  const rows = db.prepare(sql).all(...params) as HitRow[];
  return rows.map((row) => ({
    kind,
    id: row.id,
    title: row.title,
    detail: row.detail,
    href: href(row.id),
  }));
}

export function searchWorkspace(
  organizationId: string,
  term: string,
  limit = 8,
  db: Db = getDb(),
): SearchHit[] {
  const value = term.trim();
  if (value.length < 2) return [];
  const pattern = like(value);
  const hits: SearchHit[] = [];

  hits.push(
    ...queryHits(
      db,
      `SELECT id, name AS title, COALESCE(email, phone) AS detail FROM customers
       WHERE organization_id = ? AND (name LIKE ? OR email LIKE ? OR phone LIKE ? OR company_name LIKE ?)
       ORDER BY name COLLATE NOCASE LIMIT ?`,
      [organizationId, pattern, pattern, pattern, pattern, limit],
      "customer",
      (id) => `/crm/contacts/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT id, name AS title, COALESCE(industry, website) AS detail FROM companies
       WHERE organization_id = ? AND (name LIKE ? OR industry LIKE ? OR website LIKE ?)
       ORDER BY name COLLATE NOCASE LIMIT ?`,
      [organizationId, pattern, pattern, pattern, limit],
      "company",
      (id) => `/crm/companies/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT id, name AS title, COALESCE(sku, description) AS detail FROM products_services
       WHERE organization_id = ? AND (name LIKE ? OR sku LIKE ? OR description LIKE ?)
       ORDER BY name COLLATE NOCASE LIMIT ?`,
      [organizationId, pattern, pattern, pattern, limit],
      "product",
      () => "/invoicer/products",
    ),
    ...queryHits(
      db,
      `SELECT id, invoice_number AS title, status AS detail FROM invoices
       WHERE organization_id = ? AND (invoice_number LIKE ? OR notes LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "invoice",
      (id) => `/invoicer/invoices/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT id, quotation_number AS title, status AS detail FROM quotations
       WHERE organization_id = ? AND (quotation_number LIKE ? OR notes LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "quotation",
      (id) => `/invoicer/quotations/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT id, title, status AS detail FROM deals
       WHERE organization_id = ? AND (title LIKE ? OR notes LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "deal",
      (id) => `/crm/deals/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT id, name AS title, COALESCE(email, company_name) AS detail FROM leads
       WHERE organization_id = ? AND (name LIKE ? OR email LIKE ? OR company_name LIKE ? OR notes LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, pattern, pattern, limit],
      "lead",
      () => "/crm/leads",
    ),
    ...queryHits(
      db,
      `SELECT id, title, status AS detail FROM tasks
       WHERE organization_id = ? AND (title LIKE ? OR description LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "task",
      () => "/crm/tasks",
    ),
    ...queryHits(
      db,
      `SELECT id, COALESCE(subject, channel) AS title, status AS detail FROM conversations
       WHERE organization_id = ? AND (subject LIKE ? OR channel LIKE ?)
       ORDER BY created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "conversation",
      (id) => `/crm/inbox/${id}`,
    ),
    ...queryHits(
      db,
      `SELECT r.id, COALESCE(c.name, 'Review request') AS title, r.status AS detail
       FROM review_requests r LEFT JOIN customers c ON c.id = r.customer_id
       WHERE r.organization_id = ? AND (c.name LIKE ? OR r.source_reference LIKE ?)
       ORDER BY r.created_at DESC LIMIT ?`,
      [organizationId, pattern, pattern, limit],
      "review_request",
      (id) => `/reviews/requests/${id}`,
    ),
  );

  return hits;
}
