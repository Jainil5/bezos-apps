import { getDb, transaction, type Db } from "@/server/db/connection";
import {
  createCustomer,
  findCompanyByName,
  findDuplicateCustomers,
  getCompany,
  getCustomer,
  recordActivity,
  recordAuditEvent,
  updateCustomer,
  type CustomerRow,
} from "@/server/repositories/shared";
import { listInvoices, listPayments } from "@/server/repositories/invoicer";
import { listDeals, listTasks } from "@/server/repositories/crm";
import { listSubmissions } from "@/server/repositories/reviews";
import { parseCsv, toCsv } from "./csv";

export interface CustomerInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  companyId?: string | null;
  notes?: string | null;
}

/**
 * Creates a shared customer. Duplicate candidates are returned so the UI can
 * ask the user to review them; nothing is merged automatically.
 */
export function createSharedCustomer(
  organizationId: string,
  input: CustomerInput,
  options: { userId?: string | null; sourceApp?: string; allowDuplicates?: boolean } = {},
  db: Db = getDb(),
): { customer: CustomerRow; duplicates: CustomerRow[] } {
  if (!input.name?.trim()) throw new Error("Customer name is required");
  const duplicates = findDuplicateCustomers(
    organizationId,
    { email: input.email, phone: input.phone, name: input.name },
    db,
  );
  if (duplicates.length > 0 && !options.allowDuplicates) {
    return { customer: duplicates[0], duplicates };
  }
  const companyId = resolveCompanyId(organizationId, input.companyId, db);
  const customer = transaction(() => {
    const created = createCustomer(organizationId, { ...input, companyId }, db);
    recordActivity(
      {
        organizationId,
        customerId: created.id,
        activityType: "customer_created",
        sourceApp: options.sourceApp ?? "suite",
        title: `Customer ${created.name} added`,
        entityType: "customer",
        entityId: created.id,
        createdBy: options.userId ?? null,
      },
      db,
    );
    return created;
  }, db);
  return { customer, duplicates: [] };
}

export function updateSharedCustomer(
  organizationId: string,
  id: string,
  input: CustomerInput,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const existing = getCustomer(organizationId, id, db);
  if (!existing) throw new Error("Customer not found");
  if (!input.name?.trim()) throw new Error("Customer name is required");
  // An absent companyId keeps the stored link; an explicit value is validated.
  const companyId =
    input.companyId === undefined ? existing.company_id : resolveCompanyId(organizationId, input.companyId, db);
  transaction(() => {
    updateCustomer(organizationId, id, { ...input, companyId }, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "customer.update",
        entityType: "customer",
        entityId: id,
      },
      db,
    );
  }, db);
}

function resolveCompanyId(
  organizationId: string,
  companyId: string | null | undefined,
  db: Db,
): string | null {
  if (!companyId) return null;
  if (!getCompany(organizationId, companyId, db)) {
    throw new Error("Selected company does not exist");
  }
  return companyId;
}

/**
 * Merges `sourceId` into `targetId` after explicit user confirmation. Every
 * app record that referenced the source customer is re-pointed in one
 * transaction so no app keeps a private copy of the customer.
 */
export function mergeCustomers(
  organizationId: string,
  sourceId: string,
  targetId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (sourceId === targetId) throw new Error("Choose two different customers");
  const source = getCustomer(organizationId, sourceId, db);
  const target = getCustomer(organizationId, targetId, db);
  if (!source || !target) throw new Error("Customer not found");

  transaction(() => {
    const repoint = (sql: string) => db.prepare(sql).run(targetId, organizationId, sourceId);
    repoint("UPDATE quotations SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint("UPDATE invoices SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint("UPDATE documents SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint("UPDATE activities SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint("UPDATE tasks SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint("UPDATE deals SET customer_id = ? WHERE organization_id = ? AND customer_id = ?");
    repoint(
      "UPDATE crm_activities SET customer_id = ? WHERE organization_id = ? AND customer_id = ?",
    );
    repoint(
      "UPDATE conversations SET customer_id = ? WHERE organization_id = ? AND customer_id = ?",
    );
    repoint(
      "UPDATE review_requests SET customer_id = ? WHERE organization_id = ? AND customer_id = ?",
    );
    repoint(
      "UPDATE review_submissions SET customer_id = ? WHERE organization_id = ? AND customer_id = ?",
    );
    repoint(
      "UPDATE leads SET converted_customer_id = ? WHERE organization_id = ? AND converted_customer_id = ?",
    );
    db.prepare(
      "UPDATE attachments SET entity_id = ? WHERE organization_id = ? AND entity_type = 'customer' AND entity_id = ?",
    ).run(targetId, organizationId, sourceId);
    db.prepare("DELETE FROM contact_profiles WHERE organization_id = ? AND customer_id = ?").run(
      organizationId,
      sourceId,
    );
    db.prepare("DELETE FROM customer_tag_links WHERE organization_id = ? AND customer_id = ?").run(
      organizationId,
      sourceId,
    );
    db.prepare("DELETE FROM campaign_recipients WHERE customer_id = ?").run(sourceId);
    db.prepare(
      "DELETE FROM custom_field_values WHERE organization_id = ? AND entity_type = 'customer' AND entity_id = ?",
    ).run(organizationId, sourceId);
    db.prepare("DELETE FROM customers WHERE organization_id = ? AND id = ?").run(
      organizationId,
      sourceId,
    );
    recordActivity(
      {
        organizationId,
        customerId: targetId,
        activityType: "customer_merged",
        sourceApp: "crm",
        title: `Merged ${source.name} into ${target.name}`,
        entityType: "customer",
        entityId: targetId,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "customer.merge",
        entityType: "customer",
        entityId: targetId,
        metadata: { sourceId },
      },
      db,
    );
  }, db);
}

export interface CsvImportResult {
  created: number;
  skipped: number;
  errors: string[];
}

const CUSTOMER_CSV_HEADERS = ["name", "email", "phone", "company", "notes"];

export function importCustomersFromCsv(
  organizationId: string,
  csvText: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): CsvImportResult {
  const rows = parseCsv(csvText);
  if (rows.length === 0) return { created: 0, skipped: 0, errors: ["The file is empty"] };
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const nameIndex = header.indexOf("name");
  if (nameIndex === -1) {
    return { created: 0, skipped: 0, errors: ['The file must contain a "name" column'] };
  }
  const indexOf = (column: string) => header.indexOf(column);
  const result: CsvImportResult = { created: 0, skipped: 0, errors: [] };

  rows.slice(1).forEach((row, rowNumber) => {
    const name = row[nameIndex]?.trim();
    if (!name) {
      result.errors.push(`Row ${rowNumber + 2}: name is required`);
      result.skipped += 1;
      return;
    }
    const email = indexOf("email") >= 0 ? row[indexOf("email")]?.trim() : "";
    const phone = indexOf("phone") >= 0 ? row[indexOf("phone")]?.trim() : "";
    const companyName = indexOf("company") >= 0 ? row[indexOf("company")]?.trim() : "";
    const notes = indexOf("notes") >= 0 ? row[indexOf("notes")]?.trim() : "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      result.errors.push(`Row ${rowNumber + 2}: "${email}" is not a valid email`);
      result.skipped += 1;
      return;
    }
    const duplicates = findDuplicateCustomers(organizationId, { email, phone, name }, db);
    if (duplicates.length > 0) {
      result.skipped += 1;
      return;
    }
    const company = companyName ? findCompanyByName(organizationId, companyName, db) : null;
    createSharedCustomer(
      organizationId,
      {
        name,
        email,
        phone,
        companyName,
        companyId: company?.id ?? null,
        notes,
      },
      { userId: options.userId ?? null, sourceApp: "crm" },
      db,
    );
    result.created += 1;
  });
  return result;
}

export function exportCustomersToCsv(organizationId: string, db: Db = getDb()): string {
  const rows = db
    .prepare("SELECT * FROM customers WHERE organization_id = ? ORDER BY name COLLATE NOCASE")
    .all(organizationId) as CustomerRow[];
  return toCsv([
    CUSTOMER_CSV_HEADERS,
    ...rows.map((row) => [row.name, row.email, row.phone, row.company_name, row.notes]),
  ]);
}

export interface Customer360 {
  customer: CustomerRow;
  invoices: ReturnType<typeof listInvoices>;
  payments: ReturnType<typeof listPayments>;
  deals: ReturnType<typeof listDeals>;
  tasks: ReturnType<typeof listTasks>;
  reviews: ReturnType<typeof listSubmissions>;
  activities: ReturnType<typeof listCustomerActivitiesSafe>;
  outstandingMinor: number;
}

function listCustomerActivitiesSafe(organizationId: string, customerId: string, db: Db) {
  return db
    .prepare(
      `SELECT * FROM activities WHERE organization_id = ? AND customer_id = ?
       ORDER BY occurred_at DESC LIMIT 100`,
    )
    .all(organizationId, customerId) as {
    id: string;
    activity_type: string;
    source_app: string;
    title: string;
    description: string | null;
    occurred_at: string;
  }[];
}

/** Cross-app view of one shared customer. Invoicer and Reviews AI stay owners. */
export function getCustomer360(
  organizationId: string,
  customerId: string,
  db: Db = getDb(),
): Customer360 | null {
  const customer = getCustomer(organizationId, customerId, db);
  if (!customer) return null;
  const invoices = listInvoices(organizationId, { customerId }, db);
  const outstandingMinor = invoices
    .filter((invoice) => !["draft", "cancelled", "void"].includes(invoice.status))
    .reduce((sum, invoice) => sum + Math.max(0, invoice.balance_minor), 0);
  return {
    customer,
    invoices,
    payments: listPayments(organizationId, { customerId }, db),
    deals: listDeals(organizationId, { customerId }, db),
    tasks: listTasks(organizationId, { customerId }, db),
    reviews: listSubmissions(organizationId, { customerId }, db),
    activities: listCustomerActivitiesSafe(organizationId, customerId, db),
    outstandingMinor,
  };
}
