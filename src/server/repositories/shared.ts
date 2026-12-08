import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  created_at: string;
}

export interface OrganizationRow {
  id: string;
  name: string;
  industry: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  created_at: string;
}

export interface BusinessProfileRow {
  id: string;
  organization_id: string;
  legal_name: string | null;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  logo_path: string | null;
  updated_at: string;
}

export interface BranchRow {
  id: string;
  organization_id: string;
  name: string;
  address: string | null;
  phone: string | null;
  is_active: number;
  created_at: string;
}

export interface CustomerRow {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  company_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyRow {
  id: string;
  organization_id: string;
  name: string;
  website: string | null;
  industry: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductServiceRow {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  type: string;
  sku: string | null;
  default_price_minor: number;
  currency: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface ActivityRow {
  id: string;
  organization_id: string;
  customer_id: string | null;
  activity_type: string;
  source_app: string;
  title: string;
  description: string | null;
  entity_type: string | null;
  entity_id: string | null;
  occurred_at: string;
  created_by: string | null;
  created_at: string;
}

export interface AuditEventRow {
  id: string;
  organization_id: string;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_json: string | null;
  created_at: string;
}

/* ------------------------------ users & orgs ----------------------------- */

export function createUser(
  input: { email: string; passwordHash: string; displayName: string },
  db: Db = getDb(),
): UserRow {
  const user: UserRow = {
    id: newId("usr"),
    email: input.email.trim().toLowerCase(),
    password_hash: input.passwordHash,
    display_name: input.displayName,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO users (id, email, password_hash, display_name, created_at)
     VALUES (@id, @email, @password_hash, @display_name, @created_at)`,
  ).run(user);
  return user;
}

export function findUserByEmail(email: string, db: Db = getDb()): UserRow | null {
  return (
    (db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email.trim().toLowerCase()) as UserRow | undefined) ?? null
  );
}

export function findUserById(id: string, db: Db = getDb()): UserRow | null {
  return (db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined) ?? null;
}

export function countUsers(db: Db = getDb()): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
}

export function createOrganization(
  input: {
    name: string;
    industry?: string | null;
    country?: string | null;
    currency: string;
    timezone: string;
  },
  db: Db = getDb(),
): OrganizationRow {
  const organization: OrganizationRow = {
    id: newId("org"),
    name: input.name,
    industry: input.industry ?? null,
    country: input.country ?? null,
    currency: input.currency,
    timezone: input.timezone,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO organizations (id, name, industry, country, currency, timezone, created_at)
     VALUES (@id, @name, @industry, @country, @currency, @timezone, @created_at)`,
  ).run(organization);
  return organization;
}

export function addOrganizationMember(
  input: { organizationId: string; userId: string; role?: string },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO organization_members (id, organization_id, user_id, role, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(newId("mem"), input.organizationId, input.userId, input.role ?? "owner", nowIso());
}

export function listOrganizationUsers(organizationId: string, db: Db = getDb()): UserRow[] {
  return db
    .prepare(
      `SELECT u.* FROM users u
       JOIN organization_members m ON m.user_id = u.id
       WHERE m.organization_id = ?
       ORDER BY u.display_name`,
    )
    .all(organizationId) as UserRow[];
}

export function listOrganizationsForUser(userId: string, db: Db = getDb()): OrganizationRow[] {
  return db
    .prepare(
      `SELECT o.* FROM organizations o
       JOIN organization_members m ON m.organization_id = o.id
       WHERE m.user_id = ?
       ORDER BY o.created_at`,
    )
    .all(userId) as OrganizationRow[];
}

export function getOrganization(id: string, db: Db = getDb()): OrganizationRow | null {
  return (
    (db.prepare("SELECT * FROM organizations WHERE id = ?").get(id) as
      | OrganizationRow
      | undefined) ?? null
  );
}

export function updateOrganization(
  id: string,
  input: {
    name: string;
    industry?: string | null;
    country?: string | null;
    currency: string;
    timezone: string;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE organizations
     SET name = @name, industry = @industry, country = @country,
         currency = @currency, timezone = @timezone
     WHERE id = @id`,
  ).run({
    id,
    name: input.name,
    industry: input.industry ?? null,
    country: input.country ?? null,
    currency: input.currency,
    timezone: input.timezone,
  });
}

export function getBusinessProfile(
  organizationId: string,
  db: Db = getDb(),
): BusinessProfileRow | null {
  return (
    (db
      .prepare("SELECT * FROM business_profiles WHERE organization_id = ?")
      .get(organizationId) as BusinessProfileRow | undefined) ?? null
  );
}

export function upsertBusinessProfile(
  organizationId: string,
  input: {
    legalName?: string | null;
    displayName?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    logoPath?: string | null;
  },
  db: Db = getDb(),
): void {
  const existing = getBusinessProfile(organizationId, db);
  const values = {
    legal_name: input.legalName ?? null,
    display_name: input.displayName ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    address: input.address ?? null,
    logo_path: input.logoPath ?? null,
    updated_at: nowIso(),
  };
  if (existing) {
    db.prepare(
      `UPDATE business_profiles
       SET legal_name = @legal_name, display_name = @display_name, email = @email,
           phone = @phone, address = @address, logo_path = @logo_path, updated_at = @updated_at
       WHERE organization_id = @organization_id`,
    ).run({ ...values, organization_id: organizationId });
    return;
  }
  db.prepare(
    `INSERT INTO business_profiles
       (id, organization_id, legal_name, display_name, email, phone, address, logo_path, updated_at)
     VALUES (@id, @organization_id, @legal_name, @display_name, @email, @phone, @address, @logo_path, @updated_at)`,
  ).run({ ...values, id: newId("bpr"), organization_id: organizationId });
}

/* -------------------------------- branches ------------------------------- */

export function listBranches(organizationId: string, db: Db = getDb()): BranchRow[] {
  return db
    .prepare("SELECT * FROM branches WHERE organization_id = ? ORDER BY name")
    .all(organizationId) as BranchRow[];
}

export function createBranch(
  organizationId: string,
  input: { name: string; address?: string | null; phone?: string | null },
  db: Db = getDb(),
): BranchRow {
  const branch: BranchRow = {
    id: newId("brn"),
    organization_id: organizationId,
    name: input.name,
    address: input.address ?? null,
    phone: input.phone ?? null,
    is_active: 1,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO branches (id, organization_id, name, address, phone, is_active, created_at)
     VALUES (@id, @organization_id, @name, @address, @phone, @is_active, @created_at)`,
  ).run(branch);
  return branch;
}

export function setBranchActive(
  organizationId: string,
  id: string,
  isActive: boolean,
  db: Db = getDb(),
): void {
  db.prepare(
    "UPDATE branches SET is_active = ? WHERE organization_id = ? AND id = ?",
  ).run(isActive ? 1 : 0, organizationId, id);
}

/* ------------------------------- customers ------------------------------- */

export interface CustomerQuery {
  search?: string;
  limit?: number;
  offset?: number;
  sort?: "name" | "newest" | "oldest";
  lifecycleStage?: string;
  status?: string;
  tagId?: string;
  companyId?: string;
  ownerUserId?: string;
}

const CUSTOMER_SORTS: Record<NonNullable<CustomerQuery["sort"]>, string> = {
  name: "c.name COLLATE NOCASE ASC",
  newest: "c.created_at DESC",
  oldest: "c.created_at ASC",
};

function customerFilters(query: CustomerQuery): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  let where = "";
  const search = query.search?.trim();
  if (search) {
    where +=
      " AND (c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR c.company_name LIKE ?)";
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  if (query.lifecycleStage || query.status || query.ownerUserId) {
    where += " AND p.id IS NOT NULL";
    if (query.lifecycleStage) {
      where += " AND p.lifecycle_stage = ?";
      params.push(query.lifecycleStage);
    }
    if (query.status) {
      where += " AND p.status = ?";
      params.push(query.status);
    }
    if (query.ownerUserId) {
      where += " AND p.owner_user_id = ?";
      params.push(query.ownerUserId);
    }
  }
  if (query.tagId) {
    where +=
      " AND EXISTS (SELECT 1 FROM customer_tag_links l WHERE l.customer_id = c.id AND l.tag_id = ?)";
    params.push(query.tagId);
  }
  if (query.companyId) {
    where += " AND c.company_id = ?";
    params.push(query.companyId);
  }
  return { where, params };
}

export function listCustomers(
  organizationId: string,
  query: CustomerQuery = {},
  db: Db = getDb(),
): CustomerRow[] {
  const { where, params } = customerFilters(query);
  const sql =
    `SELECT c.* FROM customers c
     LEFT JOIN contact_profiles p ON p.customer_id = c.id
     WHERE c.organization_id = ?${where}
     ORDER BY ${CUSTOMER_SORTS[query.sort ?? "name"]}
     LIMIT ? OFFSET ?`;
  return db
    .prepare(sql)
    .all(organizationId, ...params, query.limit ?? 100, query.offset ?? 0) as CustomerRow[];
}

export function countCustomers(
  organizationId: string,
  query: CustomerQuery = {},
  db: Db = getDb(),
): number {
  const { where, params } = customerFilters(query);
  const sql = `SELECT COUNT(*) AS c FROM customers c
     LEFT JOIN contact_profiles p ON p.customer_id = c.id
     WHERE c.organization_id = ?${where}`;
  return (db.prepare(sql).get(organizationId, ...params) as { c: number }).c;
}

export function getCustomer(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): CustomerRow | null {
  return (
    (db
      .prepare("SELECT * FROM customers WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as CustomerRow | undefined) ?? null
  );
}

/** Possible duplicates based on phone, email or exact name. */
export function findDuplicateCustomers(
  organizationId: string,
  input: { email?: string | null; phone?: string | null; name?: string | null },
  db: Db = getDb(),
): CustomerRow[] {
  const conditions: string[] = [];
  const params: unknown[] = [organizationId];
  if (input.email?.trim()) {
    conditions.push("LOWER(email) = LOWER(?)");
    params.push(input.email.trim());
  }
  if (input.phone?.trim()) {
    conditions.push("phone = ?");
    params.push(normalizePhone(input.phone));
  }
  if (input.name?.trim()) {
    conditions.push("LOWER(name) = LOWER(?)");
    params.push(input.name.trim());
  }
  if (conditions.length === 0) return [];
  return db
    .prepare(
      `SELECT * FROM customers WHERE organization_id = ? AND (${conditions.join(" OR ")})`,
    )
    .all(...params) as CustomerRow[];
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, "");
}

export function createCustomer(
  organizationId: string,
  input: {
    name: string;
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    companyId?: string | null;
    notes?: string | null;
  },
  db: Db = getDb(),
): CustomerRow {
  const timestamp = nowIso();
  const customer: CustomerRow = {
    id: newId("cus"),
    organization_id: organizationId,
    name: input.name.trim(),
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    company_name: input.companyName?.trim() || null,
    company_id: input.companyId ?? null,
    notes: input.notes?.trim() || null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO customers
       (id, organization_id, name, email, phone, company_name, company_id, notes, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @email, @phone, @company_name, @company_id, @notes, @created_at, @updated_at)`,
  ).run(customer);
  return customer;
}

export function updateCustomer(
  organizationId: string,
  id: string,
  input: {
    name: string;
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    companyId?: string | null;
    notes?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE customers
     SET name = @name, email = @email, phone = @phone, company_name = @company_name,
         company_id = @company_id, notes = @notes, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({
    id,
    organization_id: organizationId,
    name: input.name.trim(),
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    company_name: input.companyName?.trim() || null,
    company_id: input.companyId ?? null,
    notes: input.notes?.trim() || null,
    updated_at: nowIso(),
  });
}

/**
 * Merges `sourceId` into `targetId`. Only shared customer fields move; app
 * records are re-pointed by the calling service inside one transaction.
 */
export function deleteCustomerRecord(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): void {
  db.prepare("DELETE FROM customers WHERE organization_id = ? AND id = ?").run(
    organizationId,
    id,
  );
}

/* ------------------------------- companies ------------------------------- */

export function listCompanies(organizationId: string, db: Db = getDb()): CompanyRow[] {
  return db
    .prepare("SELECT * FROM companies WHERE organization_id = ? ORDER BY name COLLATE NOCASE")
    .all(organizationId) as CompanyRow[];
}

export function getCompany(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): CompanyRow | null {
  return (
    (db
      .prepare("SELECT * FROM companies WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as CompanyRow | undefined) ?? null
  );
}

export function findCompanyByName(
  organizationId: string,
  name: string,
  db: Db = getDb(),
): CompanyRow | null {
  return (
    (db
      .prepare(
        "SELECT * FROM companies WHERE organization_id = ? AND LOWER(name) = LOWER(?)",
      )
      .get(organizationId, name.trim()) as CompanyRow | undefined) ?? null
  );
}

export function createCompany(
  organizationId: string,
  input: {
    name: string;
    website?: string | null;
    industry?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    notes?: string | null;
  },
  db: Db = getDb(),
): CompanyRow {
  const timestamp = nowIso();
  const company: CompanyRow = {
    id: newId("cmp"),
    organization_id: organizationId,
    name: input.name.trim(),
    website: input.website?.trim() || null,
    industry: input.industry?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    address: input.address?.trim() || null,
    notes: input.notes?.trim() || null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO companies
       (id, organization_id, name, website, industry, phone, email, address, notes, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @website, @industry, @phone, @email, @address, @notes, @created_at, @updated_at)`,
  ).run(company);
  return company;
}

export function updateCompany(
  organizationId: string,
  id: string,
  input: {
    name: string;
    website?: string | null;
    industry?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    notes?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE companies
     SET name = @name, website = @website, industry = @industry, phone = @phone,
         email = @email, address = @address, notes = @notes, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({
    id,
    organization_id: organizationId,
    name: input.name.trim(),
    website: input.website?.trim() || null,
    industry: input.industry?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    address: input.address?.trim() || null,
    notes: input.notes?.trim() || null,
    updated_at: nowIso(),
  });
}

/* ---------------------------- products/services -------------------------- */

export function listProducts(
  organizationId: string,
  options: { includeInactive?: boolean; search?: string } = {},
  db: Db = getDb(),
): ProductServiceRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM products_services WHERE organization_id = ?";
  if (!options.includeInactive) sql += " AND is_active = 1";
  if (options.search?.trim()) {
    sql += " AND (name LIKE ? OR sku LIKE ? OR description LIKE ?)";
    const like = `%${options.search.trim()}%`;
    params.push(like, like, like);
  }
  sql += " ORDER BY name COLLATE NOCASE";
  return db.prepare(sql).all(...params) as ProductServiceRow[];
}

export function getProduct(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): ProductServiceRow | null {
  return (
    (db
      .prepare("SELECT * FROM products_services WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as ProductServiceRow | undefined) ?? null
  );
}

export function createProduct(
  organizationId: string,
  input: {
    name: string;
    description?: string | null;
    type?: string;
    sku?: string | null;
    defaultPriceMinor: number;
    currency: string;
  },
  db: Db = getDb(),
): ProductServiceRow {
  const timestamp = nowIso();
  const product: ProductServiceRow = {
    id: newId("prd"),
    organization_id: organizationId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    type: input.type ?? "service",
    sku: input.sku?.trim() || null,
    default_price_minor: input.defaultPriceMinor,
    currency: input.currency,
    is_active: 1,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO products_services
       (id, organization_id, name, description, type, sku, default_price_minor, currency, is_active, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @description, @type, @sku, @default_price_minor, @currency, @is_active, @created_at, @updated_at)`,
  ).run(product);
  return product;
}

export function updateProduct(
  organizationId: string,
  id: string,
  input: {
    name: string;
    description?: string | null;
    type?: string;
    sku?: string | null;
    defaultPriceMinor: number;
    currency: string;
    isActive?: boolean;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE products_services
     SET name = @name, description = @description, type = @type, sku = @sku,
         default_price_minor = @default_price_minor, currency = @currency,
         is_active = @is_active, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({
    id,
    organization_id: organizationId,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    type: input.type ?? "service",
    sku: input.sku?.trim() || null,
    default_price_minor: input.defaultPriceMinor,
    currency: input.currency,
    is_active: input.isActive === false ? 0 : 1,
    updated_at: nowIso(),
  });
}

/* ------------------------- activities & audit trail ---------------------- */

export function recordActivity(
  input: {
    organizationId: string;
    customerId?: string | null;
    activityType: string;
    sourceApp: string;
    title: string;
    description?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    occurredAt?: string;
    createdBy?: string | null;
  },
  db: Db = getDb(),
): ActivityRow {
  const activity: ActivityRow = {
    id: newId("act"),
    organization_id: input.organizationId,
    customer_id: input.customerId ?? null,
    activity_type: input.activityType,
    source_app: input.sourceApp,
    title: input.title,
    description: input.description ?? null,
    entity_type: input.entityType ?? null,
    entity_id: input.entityId ?? null,
    occurred_at: input.occurredAt ?? nowIso(),
    created_by: input.createdBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO activities
       (id, organization_id, customer_id, activity_type, source_app, title, description,
        entity_type, entity_id, occurred_at, created_by, created_at)
     VALUES (@id, @organization_id, @customer_id, @activity_type, @source_app, @title,
             @description, @entity_type, @entity_id, @occurred_at, @created_by, @created_at)`,
  ).run(activity);
  return activity;
}

export function listCustomerActivities(
  organizationId: string,
  customerId: string,
  limit = 100,
  db: Db = getDb(),
): ActivityRow[] {
  return db
    .prepare(
      `SELECT * FROM activities
       WHERE organization_id = ? AND customer_id = ?
       ORDER BY occurred_at DESC LIMIT ?`,
    )
    .all(organizationId, customerId, limit) as ActivityRow[];
}

export function listRecentActivities(
  organizationId: string,
  limit = 20,
  db: Db = getDb(),
): ActivityRow[] {
  return db
    .prepare(
      `SELECT * FROM activities WHERE organization_id = ?
       ORDER BY occurred_at DESC LIMIT ?`,
    )
    .all(organizationId, limit) as ActivityRow[];
}

export function recordAuditEvent(
  input: {
    organizationId: string;
    userId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: unknown;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO audit_events
       (id, organization_id, user_id, action, entity_type, entity_id, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("aud"),
    input.organizationId,
    input.userId ?? null,
    input.action,
    input.entityType,
    input.entityId ?? null,
    input.metadata === undefined ? null : JSON.stringify(input.metadata),
    nowIso(),
  );
}

export function listAuditEvents(
  organizationId: string,
  limit = 50,
  db: Db = getDb(),
): AuditEventRow[] {
  return db
    .prepare(
      `SELECT * FROM audit_events WHERE organization_id = ?
       ORDER BY created_at DESC LIMIT ?`,
    )
    .all(organizationId, limit) as AuditEventRow[];
}

/* ------------------------------ app settings ----------------------------- */

export function getAppSettings<T>(
  organizationId: string,
  appKey: string,
  fallback: T,
  db: Db = getDb(),
): T {
  const row = db
    .prepare("SELECT settings_json FROM app_settings WHERE organization_id = ? AND app_key = ?")
    .get(organizationId, appKey) as { settings_json: string } | undefined;
  if (!row) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.settings_json) as Partial<T>) };
  } catch {
    return fallback;
  }
}

export function setAppSettings(
  organizationId: string,
  appKey: string,
  settings: unknown,
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO app_settings (id, organization_id, app_key, settings_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (organization_id, app_key)
     DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`,
  ).run(newId("set"), organizationId, appKey, JSON.stringify(settings), nowIso());
}
