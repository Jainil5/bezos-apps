import { getDb, transaction, type Db } from "@/server/db/connection";
import {
  createCompany,
  getCompany,
  listCustomers,
  recordAuditEvent,
  updateCompany,
  type CompanyRow,
  type CustomerRow,
} from "@/server/repositories/shared";
import {
  listDeals,
  listLeads,
  listTasks,
  type DealRow,
  type LeadRow,
  type TaskRow,
} from "@/server/repositories/crm";

export interface CompanyInput {
  name: string;
  website?: string | null;
  industry?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
}

export function createCompanyRecord(
  organizationId: string,
  input: CompanyInput,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): CompanyRow {
  if (!input.name?.trim()) throw new Error("Company name is required");
  return transaction(() => {
    const company = createCompany(organizationId, input, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "company.create",
        entityType: "company",
        entityId: company.id,
      },
      db,
    );
    return company;
  }, db);
}

export function updateCompanyRecord(
  organizationId: string,
  id: string,
  input: CompanyInput,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getCompany(organizationId, id, db)) throw new Error("Company not found");
  if (!input.name?.trim()) throw new Error("Company name is required");
  transaction(() => {
    updateCompany(organizationId, id, input, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "company.update",
        entityType: "company",
        entityId: id,
      },
      db,
    );
  }, db);
}

export interface CompanyActivity {
  id: string;
  at: string;
  source: string;
  title: string;
  body: string | null;
}

export interface CompanyDetail {
  company: CompanyRow;
  contacts: CustomerRow[];
  deals: DealRow[];
  leads: LeadRow[];
  tasks: TaskRow[];
  activities: CompanyActivity[];
}

/**
 * Everything CRM knows about one company: its contacts, deals, leads, tasks
 * and the shared timeline of the contacts that belong to it.
 */
export function getCompanyDetail(
  organizationId: string,
  companyId: string,
  db: Db = getDb(),
): CompanyDetail | null {
  const company = getCompany(organizationId, companyId, db);
  if (!company) return null;

  const shared = db
    .prepare(
      `SELECT a.id AS id, a.occurred_at AS at, a.source_app AS source,
              a.title AS title, a.description AS body
       FROM activities a
       JOIN customers c ON c.id = a.customer_id
       WHERE a.organization_id = ? AND c.company_id = ?
       ORDER BY a.occurred_at DESC LIMIT 30`,
    )
    .all(organizationId, companyId) as CompanyActivity[];
  const crm = db
    .prepare(
      `SELECT ca.id AS id, ca.occurred_at AS at, ('crm · ' || ca.activity_type) AS source,
              ca.subject AS title, ca.body AS body
       FROM crm_activities ca
       JOIN customers c ON c.id = ca.customer_id
       WHERE ca.organization_id = ? AND c.company_id = ?
       ORDER BY ca.occurred_at DESC LIMIT 30`,
    )
    .all(organizationId, companyId) as CompanyActivity[];

  return {
    company,
    contacts: listCustomers(organizationId, { companyId, limit: 500 }, db),
    deals: listDeals(organizationId, { companyId }, db),
    leads: listLeads(organizationId, { companyId }, db),
    tasks: listTasks(organizationId, { companyId }, db),
    activities: [...shared, ...crm]
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 30),
  };
}
