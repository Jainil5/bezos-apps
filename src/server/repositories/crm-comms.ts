import { getDb, type Db } from "@/server/db/connection";
import { newId } from "@/server/db/ids";
import { nowIso } from "@/lib/date";
import type { TagRow } from "./crm";

export interface ConversationRow {
  id: string;
  organization_id: string;
  customer_id: string | null;
  channel: string;
  subject: string | null;
  status: string;
  assigned_user_id: string | null;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  direction: string;
  channel: string;
  sender: string | null;
  body: string;
  sent_at: string;
  is_manual: number;
  created_by: string | null;
  created_at: string;
}

export interface ConversationNoteRow {
  id: string;
  conversation_id: string;
  body: string;
  created_by: string | null;
  created_at: string;
}

export interface MessageTemplateRow {
  id: string;
  organization_id: string;
  name: string;
  channel: string;
  subject: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface CampaignRow {
  id: string;
  organization_id: string;
  name: string;
  channel: string;
  template_id: string | null;
  segment_json: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignRecipientRow {
  id: string;
  campaign_id: string;
  customer_id: string;
  status: string;
  created_at: string;
}

export interface AutomationRuleRow {
  id: string;
  organization_id: string;
  name: string;
  trigger_type: string;
  condition_json: string | null;
  action_type: string;
  action_config_json: string | null;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AutomationRunRow {
  id: string;
  organization_id: string;
  rule_id: string;
  trigger_entity_type: string | null;
  trigger_entity_id: string | null;
  status: string;
  error: string | null;
  executed_at: string;
}

/* ------------------------------ conversations ---------------------------- */

export function createConversation(
  organizationId: string,
  input: {
    customerId?: string | null;
    channel: string;
    subject?: string | null;
    assignedUserId?: string | null;
  },
  db: Db = getDb(),
): ConversationRow {
  const timestamp = nowIso();
  const row: ConversationRow = {
    id: newId("cnv"),
    organization_id: organizationId,
    customer_id: input.customerId ?? null,
    channel: input.channel,
    subject: input.subject?.trim() || null,
    status: "open",
    assigned_user_id: input.assignedUserId ?? null,
    last_message_at: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO conversations
       (id, organization_id, customer_id, channel, subject, status, assigned_user_id,
        last_message_at, created_at, updated_at)
     VALUES (@id, @organization_id, @customer_id, @channel, @subject, @status, @assigned_user_id,
             @last_message_at, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function getConversation(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): ConversationRow | null {
  return (
    (db
      .prepare("SELECT * FROM conversations WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as ConversationRow | undefined) ?? null
  );
}

export function listConversations(
  organizationId: string,
  filters: { status?: string; search?: string } = {},
  db: Db = getDb(),
): ConversationRow[] {
  const params: unknown[] = [organizationId];
  let sql = "SELECT * FROM conversations WHERE organization_id = ?";
  if (filters.status) {
    sql += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.search?.trim()) {
    sql += " AND (subject LIKE ? OR channel LIKE ?)";
    const like = `%${filters.search.trim()}%`;
    params.push(like, like);
  }
  sql += " ORDER BY COALESCE(last_message_at, created_at) DESC";
  return db.prepare(sql).all(...params) as ConversationRow[];
}

export function updateConversation(
  organizationId: string,
  id: string,
  patch: Partial<ConversationRow>,
  db: Db = getDb(),
): void {
  const keys = Object.keys(patch).filter((key) => key !== "id" && key !== "organization_id");
  if (keys.length === 0) return;
  const assignments = keys.map((key) => `${key} = @${key}`).join(", ");
  db.prepare(
    `UPDATE conversations SET ${assignments}, updated_at = @updated_at
     WHERE organization_id = @organization_id AND id = @id`,
  ).run({ ...patch, id, organization_id: organizationId, updated_at: nowIso() });
}

export function addMessage(
  conversationId: string,
  input: {
    direction: "inbound" | "outbound";
    channel: string;
    sender?: string | null;
    body: string;
    sentAt?: string;
    createdBy?: string | null;
  },
  db: Db = getDb(),
): MessageRow {
  const row: MessageRow = {
    id: newId("msg"),
    conversation_id: conversationId,
    direction: input.direction,
    channel: input.channel,
    sender: input.sender?.trim() || null,
    body: input.body,
    sent_at: input.sentAt ?? nowIso(),
    is_manual: 1,
    created_by: input.createdBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO messages
       (id, conversation_id, direction, channel, sender, body, sent_at, is_manual, created_by, created_at)
     VALUES (@id, @conversation_id, @direction, @channel, @sender, @body, @sent_at, @is_manual, @created_by, @created_at)`,
  ).run(row);
  return row;
}

export function listMessages(conversationId: string, db: Db = getDb()): MessageRow[] {
  return db
    .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY sent_at ASC")
    .all(conversationId) as MessageRow[];
}

export function addConversationNote(
  conversationId: string,
  input: { body: string; createdBy?: string | null },
  db: Db = getDb(),
): ConversationNoteRow {
  const row: ConversationNoteRow = {
    id: newId("cno"),
    conversation_id: conversationId,
    body: input.body,
    created_by: input.createdBy ?? null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO conversation_notes (id, conversation_id, body, created_by, created_at)
     VALUES (@id, @conversation_id, @body, @created_by, @created_at)`,
  ).run(row);
  return row;
}

export function listConversationNotes(
  conversationId: string,
  db: Db = getDb(),
): ConversationNoteRow[] {
  return db
    .prepare("SELECT * FROM conversation_notes WHERE conversation_id = ? ORDER BY created_at DESC")
    .all(conversationId) as ConversationNoteRow[];
}

export function recordConversationAssignment(
  conversationId: string,
  input: { assignedUserId: string | null; assignedBy?: string | null },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO conversation_assignments
       (id, conversation_id, assigned_user_id, assigned_by, assigned_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(newId("cas"), conversationId, input.assignedUserId, input.assignedBy ?? null, nowIso());
}

export function listConversationTags(conversationId: string, db: Db = getDb()): TagRow[] {
  return db
    .prepare(
      `SELECT t.* FROM contact_tags t
       JOIN conversation_tag_links l ON l.tag_id = t.id
       WHERE l.conversation_id = ? ORDER BY t.name`,
    )
    .all(conversationId) as TagRow[];
}

export function setConversationTag(
  organizationId: string,
  conversationId: string,
  tagId: string,
  enabled: boolean,
  db: Db = getDb(),
): void {
  if (enabled) {
    db.prepare(
      `INSERT INTO conversation_tag_links (id, organization_id, conversation_id, tag_id, created_at)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT (conversation_id, tag_id) DO NOTHING`,
    ).run(newId("ctl"), organizationId, conversationId, tagId, nowIso());
    return;
  }
  db.prepare(
    "DELETE FROM conversation_tag_links WHERE conversation_id = ? AND tag_id = ?",
  ).run(conversationId, tagId);
}

/* -------------------------------- templates ------------------------------ */

export function listMessageTemplates(
  organizationId: string,
  db: Db = getDb(),
): MessageTemplateRow[] {
  return db
    .prepare("SELECT * FROM message_templates WHERE organization_id = ? ORDER BY name")
    .all(organizationId) as MessageTemplateRow[];
}

export function getMessageTemplate(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): MessageTemplateRow | null {
  return (
    (db
      .prepare("SELECT * FROM message_templates WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as MessageTemplateRow | undefined) ?? null
  );
}

export function createMessageTemplate(
  organizationId: string,
  input: { name: string; channel: string; subject?: string | null; body: string },
  db: Db = getDb(),
): MessageTemplateRow {
  const timestamp = nowIso();
  const row: MessageTemplateRow = {
    id: newId("tpl"),
    organization_id: organizationId,
    name: input.name.trim(),
    channel: input.channel,
    subject: input.subject?.trim() || null,
    body: input.body,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO message_templates
       (id, organization_id, name, channel, subject, body, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @channel, @subject, @body, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

/* -------------------------------- campaigns ------------------------------ */

export function listCampaigns(organizationId: string, db: Db = getDb()): CampaignRow[] {
  return db
    .prepare("SELECT * FROM campaigns WHERE organization_id = ? ORDER BY created_at DESC")
    .all(organizationId) as CampaignRow[];
}

export function getCampaign(
  organizationId: string,
  id: string,
  db: Db = getDb(),
): CampaignRow | null {
  return (
    (db
      .prepare("SELECT * FROM campaigns WHERE organization_id = ? AND id = ?")
      .get(organizationId, id) as CampaignRow | undefined) ?? null
  );
}

export function createCampaign(
  organizationId: string,
  input: {
    name: string;
    channel: string;
    templateId?: string | null;
    segment?: unknown;
    notes?: string | null;
  },
  db: Db = getDb(),
): CampaignRow {
  const timestamp = nowIso();
  const row: CampaignRow = {
    id: newId("cmp"),
    organization_id: organizationId,
    name: input.name.trim(),
    channel: input.channel,
    template_id: input.templateId ?? null,
    segment_json: input.segment ? JSON.stringify(input.segment) : null,
    status: "draft",
    notes: input.notes?.trim() || null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO campaigns
       (id, organization_id, name, channel, template_id, segment_json, status, notes, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @channel, @template_id, @segment_json, @status, @notes, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function updateCampaignStatus(
  organizationId: string,
  id: string,
  status: string,
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE campaigns SET status = ?, updated_at = ?
     WHERE organization_id = ? AND id = ?`,
  ).run(status, nowIso(), organizationId, id);
}

export function addCampaignRecipient(
  campaignId: string,
  customerId: string,
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO campaign_recipients (id, campaign_id, customer_id, status, created_at)
     VALUES (?, ?, ?, 'planned', ?) ON CONFLICT (campaign_id, customer_id) DO NOTHING`,
  ).run(newId("crc"), campaignId, customerId, nowIso());
}

export function listCampaignRecipients(
  campaignId: string,
  db: Db = getDb(),
): CampaignRecipientRow[] {
  return db
    .prepare("SELECT * FROM campaign_recipients WHERE campaign_id = ? ORDER BY created_at")
    .all(campaignId) as CampaignRecipientRow[];
}

export function removeCampaignRecipient(
  campaignId: string,
  customerId: string,
  db: Db = getDb(),
): void {
  db.prepare("DELETE FROM campaign_recipients WHERE campaign_id = ? AND customer_id = ?").run(
    campaignId,
    customerId,
  );
}

export interface CampaignAudienceRow {
  customer_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  status: string;
  created_at: string;
}

/** Planned recipients of a campaign draft, joined to the shared customer record. */
export function listCampaignAudience(
  campaignId: string,
  db: Db = getDb(),
): CampaignAudienceRow[] {
  return db
    .prepare(
      `SELECT r.customer_id AS customer_id, c.name AS name, c.email AS email,
              c.phone AS phone, c.company_name AS company_name, r.status AS status,
              r.created_at AS created_at
       FROM campaign_recipients r
       JOIN customers c ON c.id = r.customer_id
       WHERE r.campaign_id = ?
       ORDER BY c.name COLLATE NOCASE`,
    )
    .all(campaignId) as CampaignAudienceRow[];
}

/* ------------------------------- automations ----------------------------- */

export function listAutomationRules(
  organizationId: string,
  db: Db = getDb(),
): AutomationRuleRow[] {
  return db
    .prepare("SELECT * FROM automation_rules WHERE organization_id = ? ORDER BY name")
    .all(organizationId) as AutomationRuleRow[];
}

export function createAutomationRule(
  organizationId: string,
  input: {
    name: string;
    triggerType: string;
    condition?: unknown;
    actionType: string;
    actionConfig?: unknown;
    isEnabled?: boolean;
  },
  db: Db = getDb(),
): AutomationRuleRow {
  const timestamp = nowIso();
  const row: AutomationRuleRow = {
    id: newId("aur"),
    organization_id: organizationId,
    name: input.name.trim(),
    trigger_type: input.triggerType,
    condition_json: input.condition ? JSON.stringify(input.condition) : null,
    action_type: input.actionType,
    action_config_json: input.actionConfig ? JSON.stringify(input.actionConfig) : null,
    is_enabled: input.isEnabled === false ? 0 : 1,
    created_at: timestamp,
    updated_at: timestamp,
  };
  db.prepare(
    `INSERT INTO automation_rules
       (id, organization_id, name, trigger_type, condition_json, action_type, action_config_json,
        is_enabled, created_at, updated_at)
     VALUES (@id, @organization_id, @name, @trigger_type, @condition_json, @action_type,
             @action_config_json, @is_enabled, @created_at, @updated_at)`,
  ).run(row);
  return row;
}

export function setAutomationRuleEnabled(
  organizationId: string,
  id: string,
  enabled: boolean,
  db: Db = getDb(),
): void {
  db.prepare(
    `UPDATE automation_rules SET is_enabled = ?, updated_at = ?
     WHERE organization_id = ? AND id = ?`,
  ).run(enabled ? 1 : 0, nowIso(), organizationId, id);
}

export function recordAutomationRun(
  input: {
    organizationId: string;
    ruleId: string;
    triggerEntityType?: string | null;
    triggerEntityId?: string | null;
    status: "success" | "error" | "skipped";
    error?: string | null;
  },
  db: Db = getDb(),
): void {
  db.prepare(
    `INSERT INTO automation_runs
       (id, organization_id, rule_id, trigger_entity_type, trigger_entity_id, status, error, executed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId("arn"),
    input.organizationId,
    input.ruleId,
    input.triggerEntityType ?? null,
    input.triggerEntityId ?? null,
    input.status,
    input.error ?? null,
    nowIso(),
  );
}

export function listAutomationRuns(
  organizationId: string,
  limit = 50,
  db: Db = getDb(),
): AutomationRunRow[] {
  return db
    .prepare(
      `SELECT * FROM automation_runs WHERE organization_id = ?
       ORDER BY executed_at DESC LIMIT ?`,
    )
    .all(organizationId, limit) as AutomationRunRow[];
}
