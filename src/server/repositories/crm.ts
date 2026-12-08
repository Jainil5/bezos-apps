import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";

export interface ContactProfileRow {
  id: string;
  organization_id: string;
  customer_id: string;
  owner_user_id: string | null;
  lifecycle_stage: string;
  status: string;
  source: string | null;
  source_detail: string | null;
  last_contacted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TagRow {
  id: string;
  organization_id: string;
  name: string;
  color: string | null;
  created_at: string;
}

export interface CustomFieldDefinitionRow {
  id: string;
  organization_id: string;
  entity_type: string;
  field_key: string;
  label: string;
  field_type: string;
  options_json: string | null;
  is_required: number;
  created_at: string;
}

export interface LeadRow {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  company_id: string | null;
  source: string | null;
  interest: string | null;
  status: string;
  owner_user_id: string | null;
  priority: string;
  notes: string | null;
  converted_customer_id: string | null;
  converted_deal_id: string | null;
  converted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PipelineRow {
  id: string;
  organization_id: string;
  name: string;
  is_default: number;
  created_at: string;
}

export interface PipelineStageRow {
  id: string;
  pipeline_id: string;
  name: string;
  position: number;
  win_probability: number;
  is_closed_won: number;
  is_closed_lost: number;
}

export interface DealRow {
  id: string;
  organization_id: string;
  pipeline_id: string;
  stage_id: string;
  customer_id: string | null;
  company_id: string | null;
  lead_id: string | null;
  title: string;
  value_minor: number;
  currency: string;
  expected_close_date: string | null;
  owner_user_id: string | null;
  probability: number;
  status: string;
  outcome_reason: string | null;
  closed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DealItemRow {
  id: string;
  deal_id: string;
  product_service_id: string | null;
  description: string;
  quantity_milli: number;
  unit_price_minor: number;
  amount_minor: number;
  sort_order: number;
}

export interface DealStageHistoryRow {
  id: string;
  organization_id: string;
  deal_id: string;
  from_stage_id: string | null;
  to_stage_id: string;
  changed_by: string | null;
  created_at: string;
}

export interface TaskRow {
  id: string;
  organization_id: string;
  title: string;
  description: string | null;
  task_type: string;
  due_at: string | null;
  priority: string;
  status: string;
  assigned_user_id: string | null;
  customer_id: string | null;
  lead_id: string | null;
  company_id: string | null;
  deal_id: string | null;
  completed_at: string | null;
  outcome: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmActivityRow {
  id: string;
  organization_id: string;
  customer_id: string | null;
  lead_id: string | null;
  deal_id: string | null;
  activity_type: string;
  subject: string;
  body: string | null;
  occurred_at: string;
  created_by: string | null;
  created_at: string;
}

/* ---------------------------- contact profiles --------------------------- */

export function getContactProfile(
  organizationId: string,
  customerId: string,
  db: Db = getDb(),
): ContactProfileRow | null {
  return (
    (db
      .prepare("SELECT * FROM contact_profiles WHERE organization_id = ? AND customer_id = ?")
      .get(organizationId, customerId) as ContactProfileRow | undefined) ?? null
  );
}

export function upsertContactProfile(
  organizationId: string,
  customerId: string,
  input: {
    ownerUserId?: string | null;
    lifecycleStage?: string;
    status?: string;
    source?: string | null;
    sourceDetail?: string | null;
    lastContactedAt?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO contact_profiles
       (id, organization_id, customer_id, owner_user_id, lifecycle_stage, status, source,
        source_detail, last_contacted_at, created_at, updated_at)
     VALUES (@id, @organization_id, @customer_id, @owner_user_id, @lifecycle_stage, @status, @source,
             @source_detail, @last_contacted_at, @created_at, @updated_at)
     ON CONFLICT (customer_id) DO UPDATE SET
       owner_user_id = excluded.owner_user_id,
       lifecycle_stage = excluded.lifecycle_stage,
       status = excluded.status,
       source = excluded.source,
       source_detail = excluded.source_detail,
       last_contacted_at = excluded.last_contacted_at,
       updated_at = excluded.updated_at`,
  ).run({
    id: newId("cpr"),
    organization_id: organizationId,
    customer_id: customerId,
    owner_user_id: input.ownerUserId ?? null,
    lifecycle_stage: input.lifecycleStage ?? "prospect",
    status: input.status ?? "active",
    source: input.source ?? null,
    source_detail: input.sourceDetail ?? null,
    last_contacted_at: input.lastContactedAt ?? null,
    created_at: nowIso(),
    updated_at: nowIso(),
  });
}

/* ---------------------------------- tags --------------------------------- */

export function listTags(organizationId: string, db: Db = getDb()): TagRow[] {
  return db
    .prepare("SELECT * FROM contact_tags WHERE organization_id = ? ORDER BY name")
    .all(organizationId) as TagRow[];
}

export function createTag(
  organizationId: string,
  input: { name: string; color?: string | null },
  db: Db = getDb(),
): TagRow {
  const tag: TagRow = {
    id: newId("tag"),
    organization_id: organizationId,
    name: input.name.trim(),
    color: input.color ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO contact_tags (id, organization_id, name, color, created_at)
     VALUES (@id, @organization_id, @name, @color, @created_at)
     ON CONFLICT (organization_id, name) DO NOTHING`,
  ).run(tag);
  return (
    (db
      .prepare("SELECT * FROM contact_tags WHERE organization_id = ? AND name = ?")
      .get(organizationId, tag.name) as TagRow) ?? tag
  );
}

export function listCustomerTags(customerId: string, db: Db = getDb()): TagRow[] {
  return db
    .prepare(
      `SELECT t.* FROM contact_tags t
       JOIN customer_tag_links l ON l.tag_id = t.id
       WHERE l.customer_id = ? ORDER BY t.name`,
    )
    .all(customerId) as TagRow[];
}

export function setCustomerTag(
  organizationId: string,
  customerId: string,
  tagId: string,
  enabled: boolean,
  db: Db = getDb(),
): void {
  if (enabled) {
    db.prepare(
      `INSERT INTO customer_tag_links (id, organization_id, customer_id, tag_id, created_at)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT (customer_id, tag_id) DO NOTHING`,
    ).run(newId("tlk"), organizationId, customerId, tagId, nowIso());
    return;
  }
  db.prepare("DELETE FROM customer_tag_links WHERE customer_id = ? AND tag_id = ?").run(
    customerId,
    tagId,
  );
}

/* ----------------------------- custom fields ----------------------------- */

export function listCustomFieldDefinitions(
  organizationId: string,
  entityType: string,
  db: Db = getDb(),
): CustomFieldDefinitionRow[] {
  return db
    .prepare(
      `SELECT * FROM custom_field_definitions
       WHERE organization_id = ? AND entity_type = ? ORDER BY label`,
    )
    .all(organizationId, entityType) as CustomFieldDefinitionRow[];
}

export function createCustomFieldDefinition(
  organizationId: string,
  input: {
    entityType: string;
    fieldKey: string;
    label: string;
    fieldType: string;
    options?: string[];
    isRequired?: boolean;
  },
  db: Db = getDb(),
): CustomFieldDefinitionRow {
  const row: CustomFieldDefinitionRow = {
    id: newId("cfd"),
    organization_id: organizationId,
    entity_type: input.entityType,
    field_key: input.fieldKey,
    label: input.label,
    field_type: input.fieldType,
    options_json: input.options ? JSON.stringify(input.options) : null,
    is_required: input.isRequired ? 1 : 0,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO custom_field_definitions
       (id, organization_id, entity_type, field_key, label, field_type, options_json, is_required, created_at)
     VALUES (@id, @organization_id, @entity_type, @field_key, @label, @field_type, @options_json, @is_required, @created_at)`,
  ).run(row);
  return row;
}

export function listCustomFieldValues(
  organizationId: string,
  entityType: string,
  entityId: string,
  db: Db = getDb(),
): { definition_id: string; label: string; value_json: string | null }[] {
  return db
    .prepare(
      `SELECT v.definition_id, d.label, v.value_json
       FROM custom_field_definitions d
       LEFT JOIN custom_field_values v
         ON v.definition_id = d.id AND v.entity_id = ? AND v.entity_type = ?
       WHERE d.organization_id = ? AND d.entity_type = ?
       ORDER BY d.label`,
    )
    .all(entityId, entityType, organizationId, entityType) as {
    definition_id: string;
    label: string;
    value_json: string | null;
  }[];
}

export function setCustomFieldValue(
  organizationId: string,
  input: {
    definitionId: string;
    entityType: string;
    entityId: string;
    value: unknown;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO custom_field_values
       (id, organization_id, definition_id, entity_type, entity_id, value_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (definition_id, entity_id) DO UPDATE SET
       value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(
    newId("cfv"),
    organizationId,
    input.definitionId,
    input.entityType,
    input.entityId,
    JSON.stringify(input.value ?? null),
    nowIso(),
  );
}

/* ---------------------------------- leads -------------------------------- */

export function createLead(
  organizationId: string,
  input: {
    name: string;
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    companyId?: string | null;
    source?: string | null;
    interest?: string | null;
    status?: string;
    ownerUserId?: string | null;
    priority?: string;
    notes?: string | null;
  },
  db: Db = getDb(),
): LeadRow {
  const timestamp = nowIso();
  const lead: LeadRow = {
    id: newId("led"),
    organization_id: organizationId,
    name: input.name.trim(),
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    company_name: input.companyName?.trim() || null,
    company_id: input.companyId ?? null,
    source: input.source?.trim() || null,
    interest: input.interest?.trim() || null,
    status: input.status ?? "new",
    owner_user_id: input.ownerUserId ?? null,
    priority: input.priority ?? "medium",
    notes: input.notes?.trim() || null,
    converted_customer_id: null,
    converted_deal_id: null,
    converted_at: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO leads
       (id, organization_id, name, email, phone, company_name, company_id, source, interest, status,
        owner_user_id, priority, notes, converted_customer_id, converted_deal_id, converted_at,
        created_at, updated_at)
     VALUES (@id, @organization_id, @name, @email, @phone, @company_name, @company_id, @source, @interest, @status,
             @owner_user_id, @priority, @notes, @converted_customer_id, @converted_deal_id, @converted_at,
             @created_at, @updated_at)`,
  ).run(lead);
  return lead;
}

export function getLead(organizationId: string, id: string, db: Db = getDb()): LeadRow | null {
  return (
    (db
      .prepare("SELECT * FROM leads WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as LeadRow | undefined) ?? null
  );
}

export function listLeads(
  organizationId: string,
  filters: {
    status?: string;
    search?: string;
    companyId?: string;
    ownerUserId?: string;
  } = {},
  db: Db = getDb(),
): LeadRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM leads WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.companyId) {
    sql += " AND company_id = ?";
    params.push(filters.companyId);
  }
  if (filters.ownerUserId) {
    sql += " AND owner_user_id = ?";
    params.push(filters.ownerUserId);
  }
  if (filters.search?.trim()) {
    sql += " AND (name LIKE ? OR email LIKE ? OR phone LIKE ? OR company_name LIKE ?)";
    const like = `%${filters.search.trim()}%`;
    params.push(like, like, like, like);
  }
  sql += " ORDER BY created_at DESC";
  return db.prepare(sql).all(...params) as LeadRow[];
}

export function updateLead(
  organizationId: string,
  id: string,
  patch: Partial<LeadRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE leads SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({ ...patch, id, organization_id: organizationId, updated_at: nowIso() });
}

/* ------------------------------- pipelines ------------------------------- */

export function listPipelines(organizationId: string, db: Db = getDb()): PipelineRow[] {
  return db
    .prepare("SELECT * FROM pipelines WHERE organization_id = ? ORDER BY created_at")
    .all(organizationId) as PipelineRow[];
}

export function createPipeline(
  organizationId: string,
  input: { name: string; isDefault?: boolean },
  db: Db = getDb(),
): PipelineRow {
  const pipeline: PipelineRow = {
    id: newId("pip"),
    organization_id: organizationId,
    name: input.name.trim(),
    is_default: input.isDefault ? 1 : 0,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO pipelines (id, organization_id, name, is_default, created_at)
     VALUES (@id, @organization_id, @name, @is_default, @created_at)`,
  ).run(pipeline);
  return pipeline;
}

export function listPipelineStages(pipelineId: string, db: Db = getDb()): PipelineStageRow[] {
  return db
    .prepare("SELECT * FROM pipeline_stages WHERE pipeline_id = ? ORDER BY position")
    .all(pipelineId) as PipelineStageRow[];
}

export function createPipelineStage(
  pipelineId: string,
  input: {
    name: string;
    position: number;
    winProbability?: number;
    isClosedWon?: boolean;
    isClosedLost?: boolean;
  },
  db: Db = getDb(),
): PipelineStageRow {
  const stage: PipelineStageRow = {
    id: newId("stg"),
    pipeline_id: pipelineId,
    name: input.name.trim(),
    position: input.position,
    win_probability: input.winProbability ?? 0,
    is_closed_won: input.isClosedWon ? 1 : 0,
    is_closed_lost: input.isClosedLost ? 1 : 0,
  };
  db.prepare(
    `INSERT INTO pipeline_stages
       (id, pipeline_id, name, position, win_probability, is_closed_won, is_closed_lost)
     VALUES (@id, @pipeline_id, @name, @position, @win_probability, @is_closed_won, @is_closed_lost)`,
  ).run(stage);
  return stage;
}

export function getPipelineStage(
  organizationId: string,
  stageId: string,
  db: Db = getDb(),
): PipelineStageRow | null {
  return (
    (db
      .prepare(
        `SELECT s.* FROM pipeline_stages s
         JOIN pipelines p ON p.id = s.pipeline_id
         WHERE p.organization_id = ? AND s.id = ?`,
      )
      .get(organizationId, stageId) as PipelineStageRow | undefined) ?? null
  );
}

/* ---------------------------------- deals -------------------------------- */

export function createDeal(
  organizationId: string,
  input: {
    pipelineId: string;
    stageId: string;
    customerId?: string | null;
    companyId?: string | null;
    leadId?: string | null;
    title: string;
    valueMinor: number;
    currency: string;
    expectedCloseDate?: string | null;
    ownerUserId?: string | null;
    probability?: number;
    notes?: string | null;
  },
  db: Db = getDb(),
): DealRow {
  const timestamp = nowIso();
  const deal: DealRow = {
    id: newId("dea"),
    organization_id: organizationId,
    pipeline_id: input.pipelineId,
    stage_id: input.stageId,
    customer_id: input.customerId ?? null,
    company_id: input.companyId ?? null,
    lead_id: input.leadId ?? null,
    title: input.title.trim(),
    value_minor: input.valueMinor,
    currency: input.currency,
    expected_close_date: input.expectedCloseDate ?? null,
    owner_user_id: input.ownerUserId ?? null,
    probability: input.probability ?? 0,
    status: "open",
    outcome_reason: null,
    closed_at: null,
    notes: input.notes?.trim() || null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO deals
       (id, organization_id, pipeline_id, stage_id, customer_id, company_id, lead_id, title,
        value_minor, currency, expected_close_date, owner_user_id, probability, status,
        outcome_reason, closed_at, notes, created_at, updated_at)
     VALUES (@id, @organization_id, @pipeline_id, @stage_id, @customer_id, @company_id, @lead_id, @title,
             @value_minor, @currency, @expected_close_date, @owner_user_id, @probability, @status,
             @outcome_reason, @closed_at, @notes, @created_at, @updated_at)`,
  ).run(deal);
  return deal;
}

export function getDeal(organizationId: string, id: string, db: Db = getDb()): DealRow | null {
  return (
    (db
      .prepare("SELECT * FROM deals WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as DealRow | undefined) ?? null
  );
}

export function listDeals(
  organizationId: string,
  filters: {
    pipelineId?: string;
    stageId?: string;
    status?: string;
    customerId?: string;
    companyId?: string;
    ownerUserId?: string;
    closeFrom?: string;
    closeTo?: string;
  } = {},
  db: Db = getDb(),
): DealRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM deals WHERE organization_id = ?";
  if (filters.pipelineId) {
    sql += " AND pipeline_id = ?";
    params.push(filters.pipelineId);
  }
  if (filters.stageId) {
    sql += " AND stage_id = ?";
    params.push(filters.stageId);
  }
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.companyId) {
    sql += " AND company_id = ?";
    params.push(filters.companyId);
  }
  if (filters.ownerUserId) {
    sql += " AND owner_user_id = ?";
    params.push(filters.ownerUserId);
  }
  if (filters.closeFrom) {
    sql += " AND expected_close_date IS NOT NULL AND expected_close_date >= ?";
    params.push(filters.closeFrom);
  }
  if (filters.closeTo) {
    sql += " AND expected_close_date IS NOT NULL AND expected_close_date <= ?";
    params.push(filters.closeTo);
  }
  sql += " ORDER BY created_at DESC";
  return db.prepare(sql).all(...params) as DealRow[];
}

export function updateDeal(
  organizationId: string,
  id: string,
  patch: Partial<DealRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE deals SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({ ...patch, id, organization_id: organizationId, updated_at: nowIso() });
}

export function insertDealItem(
  item: Omit<DealItemRow, "id">,
  db: Db = getDb(),
): DealItemRow {
  const row: DealItemRow = { ...item, id: newId("dit") };
  db.prepare(
    `INSERT INTO deal_items
       (id, deal_id, product_service_id, description, quantity_milli, unit_price_minor, amount_minor, sort_order)
     VALUES (@id, @deal_id, @product_service_id, @description, @quantity_milli, @unit_price_minor, @amount_minor, @sort_order)`,
  ).run(row);
  return row;
}

export function listDealItems(dealId: string, db: Db = getDb()): DealItemRow[] {
  return db
    .prepare("SELECT * FROM deal_items WHERE deal_id = ? ORDER BY sort_order")
    .all(dealId) as DealItemRow[];
}

export function recordDealStageChange(
  input: {
    organizationId: string;
    dealId: string;
    fromStageId: string | null;
    toStageId: string;
    changedBy?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO deal_stage_history
       (id, organization_id, deal_id, from_stage_id, to_stage_id, changed_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("dsh"),
    input.organizationId,
    input.dealId,
    input.fromStageId,
    input.toStageId,
    input.changedBy ?? null,
    nowIso(),
  );
}

export function listDealStageHistory(dealId: string, db: Db = getDb()): DealStageHistoryRow[] {
  return db
    .prepare("SELECT * FROM deal_stage_history WHERE deal_id = ? ORDER BY created_at DESC")
    .all(dealId) as DealStageHistoryRow[];
}

/* ---------------------------------- tasks -------------------------------- */

export function createTask(
  organizationId: string,
  input: {
    title: string;
    description?: string | null;
    taskType?: string;
    dueAt?: string | null;
    priority?: string;
    assignedUserId?: string | null;
    customerId?: string | null;
    leadId?: string | null;
    companyId?: string | null;
    dealId?: string | null;
  },
  db: Db = getDb(),
): TaskRow {
  const timestamp = nowIso();
  const task: TaskRow = {
    id: newId("tsk"),
    organization_id: organizationId,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    task_type: input.taskType ?? "follow_up",
    due_at: input.dueAt ?? null,
    priority: input.priority ?? "medium",
    status: "open",
    assigned_user_id: input.assignedUserId ?? null,
    customer_id: input.customerId ?? null,
    lead_id: input.leadId ?? null,
    company_id: input.companyId ?? null,
    deal_id: input.dealId ?? null,
    completed_at: null,
    outcome: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO tasks
       (id, organization_id, title, description, task_type, due_at, priority, status,
        assigned_user_id, customer_id, lead_id, company_id, deal_id, completed_at, outcome,
        created_at, updated_at)
     VALUES (@id, @organization_id, @title, @description, @task_type, @due_at, @priority, @status,
             @assigned_user_id, @customer_id, @lead_id, @company_id, @deal_id, @completed_at, @outcome,
             @created_at, @updated_at)`,
  ).run(task);
  return task;
}

export function getTask(organizationId: string, id: string, db: Db = getDb()): TaskRow | null {
  return (
    (db
      .prepare("SELECT * FROM tasks WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as TaskRow | undefined) ?? null
  );
}

export function listTasks(
  organizationId: string,
  filters: {
    status?: string;
    customerId?: string;
    dealId?: string;
    leadId?: string;
    companyId?: string;
    assignedUserId?: string;
    dueBefore?: string;
    dueAfter?: string;
  } = {},
  db: Db = getDb(),
): TaskRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM tasks WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.dealId) {
    sql += " AND deal_id = ?";
    params.push(filters.dealId);
  }
  if (filters.leadId) {
    sql += " AND lead_id = ?";
    params.push(filters.leadId);
  }
  if (filters.companyId) {
    sql += " AND company_id = ?";
    params.push(filters.companyId);
  }
  if (filters.assignedUserId) {
    sql += " AND assigned_user_id = ?";
    params.push(filters.assignedUserId);
  }
  if (filters.dueBefore) {
    sql += " AND due_at IS NOT NULL AND due_at <= ?";
    params.push(filters.dueBefore);
  }
  if (filters.dueAfter) {
    sql += " AND due_at IS NOT NULL AND due_at >= ?";
    params.push(filters.dueAfter);
  }
  sql += " ORDER BY COALESCE(due_at, created_at) ASC";
  return db.prepare(sql).all(...params) as TaskRow[];
}

export function updateTask(
  organizationId: string,
  id: string,
  patch: Partial<TaskRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE tasks SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({ ...patch, id, organization_id: organizationId, updated_at: nowIso() });
}

/* ----------------------------- crm activities ---------------------------- */

export function createCrmActivity(
  organizationId: string,
  input: {
    customerId?: string | null;
    leadId?: string | null;
    dealId?: string | null;
    activityType: string;
    subject: string;
    body?: string | null;
    occurredAt?: string;
    createdBy?: string | null;
  },
  db: Db = getDb(),
): CrmActivityRow {
  const row: CrmActivityRow = {
    id: newId("cac"),
    organization_id: organizationId,
    customer_id: input.customerId ?? null,
    lead_id: input.leadId ?? null,
    deal_id: input.dealId ?? null,
    activity_type: input.activityType,
    subject: input.subject.trim(),
    body: input.body?.trim() || null,
    occurred_at: input.occurredAt ?? nowIso(),
    created_by: input.createdBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO crm_activities
       (id, organization_id, customer_id, lead_id, deal_id, activity_type, subject, body,
        occurred_at, created_by, created_at)
     VALUES (@id, @organization_id, @customer_id, @lead_id, @deal_id, @activity_type, @subject, @body,
             @occurred_at, @created_by, @created_at)`,
  ).run(row);
  return row;
}

export function listCrmActivities(
  organizationId: string,
  filters: { customerId?: string; dealId?: string; leadId?: string; limit?: number } = {},
  db: Db = getDb(),
): CrmActivityRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM crm_activities WHERE organization_id = ?";
  if (filters.customerId) {
    sql += " AND customer_id = ?";
    params.push(filters.customerId);
  }
  if (filters.dealId) {
    sql += " AND deal_id = ?";
    params.push(filters.dealId);
  }
  if (filters.leadId) {
    sql += " AND lead_id = ?";
    params.push(filters.leadId);
  }
  sql += " ORDER BY occurred_at DESC LIMIT ?";
  params.push(filters.limit ?? 50);
  return db.prepare(sql).all(...params) as CrmActivityRow[];
}
