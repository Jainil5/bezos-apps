import { getDb, transaction, type Db } from "@/server/db/connection";
import { nowIso, todayDateString } from "@/lib/date";
import { multiplyByQuantity } from "@/lib/money";
import {
  findDuplicateCustomers,
  getCompany,
  getCustomer,
  getOrganization,
  recordActivity,
  recordAuditEvent,
} from "@/server/repositories/shared";
import {
  createCrmActivity,
  createDeal,
  createLead,
  createTask,
  getDeal,
  getLead,
  getPipelineStage,
  insertDealItem,
  listDealItems,
  listPipelineStages,
  listPipelines,
  recordDealStageChange,
  updateDeal,
  updateLead,
  updateTask,
  upsertContactProfile,
  type DealRow,
  type LeadRow,
  type TaskRow,
} from "@/server/repositories/crm";
import {
  addCampaignRecipient,
  addConversationNote,
  addMessage,
  createCampaign,
  createConversation,
  getCampaign,
  getConversation,
  recordConversationAssignment,
  removeCampaignRecipient,
  setConversationTag,
  updateCampaignStatus,
  updateConversation,
} from "@/server/repositories/crm-comms";
import {
  getContactProfile,
  getTask,
  listTags,
  type ContactProfileRow,
} from "@/server/repositories/crm";
import { findUserById, listOrganizationUsers } from "@/server/repositories/shared";
import { createSharedCustomer } from "./customers";
import { createInvoice, createQuotation } from "./invoicer";
import { runAutomations } from "./automation";

export const LEAD_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "unqualified",
  "converted",
] as const;

/**
 * Ownership fields may only point at a user who belongs to the organization.
 * Passing `null` clears the owner.
 */
export function assertOrganizationUser(
  organizationId: string,
  userId: string | null | undefined,
  db: Db = getDb(),
): string | null {
  if (!userId) return null;
  const member = listOrganizationUsers(organizationId, db).some((user) => user.id === userId);
  if (!member || !findUserById(userId, db)) {
    throw new Error("That user is not a member of this business");
  }
  return userId;
}

export function createLeadRecord(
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
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): LeadRow {
  if (!input.name?.trim()) throw new Error("Lead name is required");
  const ownerUserId = assertOrganizationUser(organizationId, input.ownerUserId, db);
  if (input.companyId && !getCompany(organizationId, input.companyId, db)) {
    throw new Error("Selected company does not exist");
  }
  return transaction(() => {
    const lead = createLead(organizationId, { ...input, ownerUserId }, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "lead.create",
        entityType: "lead",
        entityId: lead.id,
      },
      db,
    );
    runAutomations(
      {
        organizationId,
        trigger: "lead_created",
        entityType: "lead",
        entityId: lead.id,
        customerId: null,
        userId: options.userId ?? null,
      },
      db,
    );
    return lead;
  }, db);
}

export function setLeadStatus(
  organizationId: string,
  leadId: string,
  status: (typeof LEAD_STATUSES)[number],
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const lead = getLead(organizationId, leadId, db);
  if (!lead) throw new Error("Lead not found");
  if (lead.status === "converted") throw new Error("A converted lead cannot be reopened");
  updateLead(organizationId, leadId, { status }, db);
  recordAuditEvent(
    {
      organizationId,
      userId: options.userId ?? null,
      action: "lead.status",
      entityType: "lead",
      entityId: leadId,
      metadata: { from: lead.status, to: status },
    },
    db,
  );
}

/**
 * Updates the editable lead fields, including owner and company. The lead's
 * conversion link is never touched here.
 */
export function updateLeadDetails(
  organizationId: string,
  leadId: string,
  input: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    companyId?: string | null;
    source?: string | null;
    interest?: string | null;
    priority?: string;
    notes?: string | null;
    ownerUserId?: string | null;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): LeadRow {
  const lead = getLead(organizationId, leadId, db);
  if (!lead) throw new Error("Lead not found");
  const patch: Partial<LeadRow> = {};
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new Error("Lead name is required");
    patch.name = input.name.trim();
  }
  if (input.email !== undefined) patch.email = input.email?.trim() || null;
  if (input.phone !== undefined) patch.phone = input.phone?.trim() || null;
  if (input.companyName !== undefined) patch.company_name = input.companyName?.trim() || null;
  if (input.companyId !== undefined) {
    if (input.companyId && !getCompany(organizationId, input.companyId, db)) {
      throw new Error("Selected company does not exist");
    }
    patch.company_id = input.companyId || null;
  }
  if (input.source !== undefined) patch.source = input.source?.trim() || null;
  if (input.interest !== undefined) patch.interest = input.interest?.trim() || null;
  if (input.priority !== undefined) patch.priority = input.priority || "medium";
  if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;
  if (input.ownerUserId !== undefined) {
    patch.owner_user_id = assertOrganizationUser(organizationId, input.ownerUserId, db);
  }

  transaction(() => {
    updateLead(organizationId, leadId, patch, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "lead.update",
        entityType: "lead",
        entityId: leadId,
      },
      db,
    );
  }, db);
  return getLead(organizationId, leadId, db) as LeadRow;
}

/**
 * Converts a lead into a shared customer and, optionally, a deal. When a
 * matching customer already exists the lead is linked to it instead of
 * creating a second customer record.
 */
export function convertLeadToCustomer(
  organizationId: string,
  leadId: string,
  input: {
    createDeal?: boolean;
    dealTitle?: string;
    dealValueMinor?: number;
    pipelineId?: string;
    stageId?: string;
  } = {},
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): { customerId: string; dealId: string | null; reusedExistingCustomer: boolean } {
  const lead = getLead(organizationId, leadId, db);
  if (!lead) throw new Error("Lead not found");
  if (lead.converted_customer_id) throw new Error("This lead is already converted");

  return transaction(() => {
    const duplicates = findDuplicateCustomers(
      organizationId,
      { email: lead.email, phone: lead.phone, name: lead.name },
      db,
    );
    let customerId: string;
    let reusedExistingCustomer = false;
    if (duplicates.length > 0) {
      customerId = duplicates[0].id;
      reusedExistingCustomer = true;
    } else {
      const created = createSharedCustomer(
        organizationId,
        {
          name: lead.name,
          email: lead.email,
          phone: lead.phone,
          companyName: lead.company_name,
          companyId: lead.company_id,
          notes: lead.notes,
        },
        { userId: options.userId ?? null, sourceApp: "crm" },
        db,
      );
      customerId = created.customer.id;
    }

    upsertContactProfile(
      organizationId,
      customerId,
      {
        ownerUserId: lead.owner_user_id,
        lifecycleStage: "customer",
        source: lead.source,
        sourceDetail: lead.interest,
        lastContactedAt: nowIso(),
      },
      db,
    );

    let dealId: string | null = null;
    if (input.createDeal) {
      const pipeline =
        (input.pipelineId
          ? listPipelines(organizationId, db).find((p) => p.id === input.pipelineId)
          : listPipelines(organizationId, db)[0]) ?? null;
      if (!pipeline) throw new Error("Create a pipeline before converting to a deal");
      const stages = listPipelineStages(pipeline.id, db);
      const stage = input.stageId
        ? stages.find((s) => s.id === input.stageId)
        : stages.find((s) => !s.is_closed_won && !s.is_closed_lost);
      if (!stage) throw new Error("Pipeline has no open stage");
      const organization = getOrganization(organizationId, db);
      const deal = createDeal(
        organizationId,
        {
          pipelineId: pipeline.id,
          stageId: stage.id,
          customerId,
          leadId: lead.id,
          title: input.dealTitle?.trim() || `${lead.name} deal`,
          valueMinor: input.dealValueMinor ?? 0,
          currency: organization?.currency ?? "USD",
          ownerUserId: lead.owner_user_id,
          probability: stage.win_probability,
          notes: lead.interest,
        },
        db,
      );
      recordDealStageChange(
        {
          organizationId,
          dealId: deal.id,
          fromStageId: null,
          toStageId: stage.id,
          changedBy: options.userId ?? null,
        },
        db,
      );
      dealId = deal.id;
    }

    updateLead(
      organizationId,
      leadId,
      {
        status: "converted",
        converted_customer_id: customerId,
        converted_deal_id: dealId,
        converted_at: nowIso(),
      },
      db,
    );
    recordActivity(
      {
        organizationId,
        customerId,
        activityType: "lead_converted",
        sourceApp: "crm",
        title: `Lead ${lead.name} converted to a customer`,
        entityType: "lead",
        entityId: leadId,
        createdBy: options.userId ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "lead.convert",
        entityType: "lead",
        entityId: leadId,
        metadata: { customerId, dealId, reusedExistingCustomer },
      },
      db,
    );
    return { customerId, dealId, reusedExistingCustomer };
  }, db);
}

/* ---------------------------------- deals -------------------------------- */

export function createDealRecord(
  organizationId: string,
  input: {
    pipelineId: string;
    stageId?: string;
    customerId?: string | null;
    companyId?: string | null;
    title: string;
    valueMinor: number;
    expectedCloseDate?: string | null;
    ownerUserId?: string | null;
    notes?: string | null;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): DealRow {
  if (!input.title?.trim()) throw new Error("Deal title is required");
  const stages = listPipelineStages(input.pipelineId, db);
  const stage = input.stageId
    ? stages.find((s) => s.id === input.stageId)
    : stages.find((s) => !s.is_closed_won && !s.is_closed_lost);
  if (!stage) throw new Error("Choose a pipeline stage");
  if (input.customerId && !getCustomer(organizationId, input.customerId, db)) {
    throw new Error("Selected customer does not exist");
  }
  if (input.companyId && !getCompany(organizationId, input.companyId, db)) {
    throw new Error("Selected company does not exist");
  }
  const ownerUserId = assertOrganizationUser(organizationId, input.ownerUserId, db);
  const organization = getOrganization(organizationId, db);

  return transaction(() => {
    const deal = createDeal(
      organizationId,
      {
        pipelineId: input.pipelineId,
        stageId: stage.id,
        customerId: input.customerId ?? null,
        companyId: input.companyId ?? null,
        title: input.title,
        valueMinor: input.valueMinor,
        currency: organization?.currency ?? "USD",
        expectedCloseDate: input.expectedCloseDate ?? null,
        ownerUserId,
        probability: stage.win_probability,
        notes: input.notes ?? null,
      },
      db,
    );
    recordDealStageChange(
      {
        organizationId,
        dealId: deal.id,
        fromStageId: null,
        toStageId: stage.id,
        changedBy: options.userId ?? null,
      },
      db,
    );
    if (deal.customer_id) {
      recordActivity(
        {
          organizationId,
          customerId: deal.customer_id,
          activityType: "deal_created",
          sourceApp: "crm",
          title: `Deal "${deal.title}" created`,
          entityType: "deal",
          entityId: deal.id,
          createdBy: options.userId ?? null,
        },
        db,
      );
    }
    return deal;
  }, db);
}

export function moveDealToStage(
  organizationId: string,
  dealId: string,
  stageId: string,
  options: { userId?: string | null; outcomeReason?: string | null } = {},
  db: Db = getDb(),
): DealRow {
  const deal = getDeal(organizationId, dealId, db);
  if (!deal) throw new Error("Deal not found");
  const stage = getPipelineStage(organizationId, stageId, db);
  if (!stage) throw new Error("Stage not found");
  if (stage.pipeline_id !== deal.pipeline_id) {
    throw new Error("The stage belongs to a different pipeline");
  }
  if (deal.status !== "open" && !stage.is_closed_won && !stage.is_closed_lost) {
    throw new Error("Reopen the deal before moving it to an open stage");
  }

  return transaction(() => {
    const status = stage.is_closed_won ? "won" : stage.is_closed_lost ? "lost" : "open";
    updateDeal(
      organizationId,
      dealId,
      {
        stage_id: stage.id,
        probability: stage.win_probability,
        status,
        closed_at: status === "open" ? null : nowIso(),
        outcome_reason:
          status === "open" ? null : (options.outcomeReason ?? deal.outcome_reason ?? null),
      },
      db,
    );
    recordDealStageChange(
      {
        organizationId,
        dealId,
        fromStageId: deal.stage_id,
        toStageId: stage.id,
        changedBy: options.userId ?? null,
      },
      db,
    );
    if (deal.customer_id) {
      recordActivity(
        {
          organizationId,
          customerId: deal.customer_id,
          activityType: `deal_${status}`,
          sourceApp: "crm",
          title:
            status === "open"
              ? `Deal "${deal.title}" moved to ${stage.name}`
              : `Deal "${deal.title}" marked ${status}`,
          entityType: "deal",
          entityId: dealId,
          createdBy: options.userId ?? null,
        },
        db,
      );
    }
    runAutomations(
      {
        organizationId,
        trigger: "deal_stage_changed",
        entityType: "deal",
        entityId: dealId,
        customerId: deal.customer_id,
        userId: options.userId ?? null,
        context: { status, stageName: stage.name },
      },
      db,
    );
    return getDeal(organizationId, dealId, db) as DealRow;
  }, db);
}

export function setDealOwner(
  organizationId: string,
  dealId: string,
  ownerUserId: string | null,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const deal = getDeal(organizationId, dealId, db);
  if (!deal) throw new Error("Deal not found");
  const owner = assertOrganizationUser(organizationId, ownerUserId, db);
  transaction(() => {
    updateDeal(organizationId, dealId, { owner_user_id: owner }, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "deal.owner",
        entityType: "deal",
        entityId: dealId,
        metadata: { ownerUserId: owner },
      },
      db,
    );
  }, db);
}

export function addDealLineItem(
  organizationId: string,
  dealId: string,
  input: {
    productServiceId?: string | null;
    description: string;
    quantityMilli: number;
    unitPriceMinor: number;
  },
  db: Db = getDb(),
): void {
  const deal = getDeal(organizationId, dealId, db);
  if (!deal) throw new Error("Deal not found");
  transaction(() => {
    const items = listDealItems(dealId, db);
    insertDealItem(
      {
        deal_id: dealId,
        product_service_id: input.productServiceId ?? null,
        description: input.description.trim(),
        quantity_milli: input.quantityMilli,
        unit_price_minor: input.unitPriceMinor,
        amount_minor: multiplyByQuantity(input.unitPriceMinor, input.quantityMilli),
        sort_order: items.length,
      },
      db,
    );
    const total = listDealItems(dealId, db).reduce((sum, item) => sum + item.amount_minor, 0);
    updateDeal(organizationId, dealId, { value_minor: total }, db);
  }, db);
}

function dealDocumentLines(dealId: string, deal: DealRow, db: Db) {
  const items = listDealItems(dealId, db);
  if (items.length > 0) {
    return items.map((item) => ({
      productServiceId: item.product_service_id,
      description: item.description,
      quantityMilli: item.quantity_milli,
      unitPriceMinor: item.unit_price_minor,
    }));
  }
  return [
    {
      productServiceId: null,
      description: deal.title,
      quantityMilli: 1000,
      unitPriceMinor: deal.value_minor,
    },
  ];
}

/** Creates a draft quotation in Invoicer from a deal. Invoicer owns the money. */
export function createQuotationFromDeal(
  organizationId: string,
  dealId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
) {
  const deal = getDeal(organizationId, dealId, db);
  if (!deal) throw new Error("Deal not found");
  if (!deal.customer_id) throw new Error("Link the deal to a customer first");
  return createQuotation(
    organizationId,
    {
      customerId: deal.customer_id,
      issueDate: todayDateString(),
      currency: deal.currency,
      notes: deal.notes,
      sourceDealId: deal.id,
      lines: dealDocumentLines(dealId, deal, db),
    },
    options,
    db,
  );
}

export function createInvoiceFromDeal(
  organizationId: string,
  dealId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
) {
  const deal = getDeal(organizationId, dealId, db);
  if (!deal) throw new Error("Deal not found");
  if (!deal.customer_id) throw new Error("Link the deal to a customer first");
  return createInvoice(
    organizationId,
    {
      customerId: deal.customer_id,
      issueDate: todayDateString(),
      currency: deal.currency,
      notes: deal.notes,
      sourceDealId: deal.id,
      lines: dealDocumentLines(dealId, deal, db),
    },
    options,
    db,
  );
}

/* ---------------------------------- tasks -------------------------------- */

export function createTaskRecord(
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
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): TaskRow {
  if (!input.title?.trim()) throw new Error("Task title is required");
  const assignedUserId = assertOrganizationUser(organizationId, input.assignedUserId, db);
  if (input.companyId && !getCompany(organizationId, input.companyId, db)) {
    throw new Error("Selected company does not exist");
  }
  return transaction(() => {
    const task = createTask(organizationId, { ...input, assignedUserId }, db);
    if (task.customer_id) {
      recordActivity(
        {
          organizationId,
          customerId: task.customer_id,
          activityType: "task_created",
          sourceApp: "crm",
          title: `Task "${task.title}" created`,
          entityType: "task",
          entityId: task.id,
          createdBy: options.userId ?? null,
        },
        db,
      );
    }
    return task;
  }, db);
}

export function completeTask(
  organizationId: string,
  taskId: string,
  input: { outcome?: string | null } = {},
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  transaction(() => {
    updateTask(
      organizationId,
      taskId,
      { status: "completed", completed_at: nowIso(), outcome: input.outcome ?? null },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "task.complete",
        entityType: "task",
        entityId: taskId,
      },
      db,
    );
  }, db);
}

export function assignTask(
  organizationId: string,
  taskId: string,
  assignedUserId: string | null,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getTask(organizationId, taskId, db)) throw new Error("Task not found");
  const assignee = assertOrganizationUser(organizationId, assignedUserId, db);
  transaction(() => {
    updateTask(organizationId, taskId, { assigned_user_id: assignee }, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "task.assign",
        entityType: "task",
        entityId: taskId,
        metadata: { assignedUserId: assignee },
      },
      db,
    );
  }, db);
}

export function logCrmActivity(
  organizationId: string,
  input: {
    customerId?: string | null;
    leadId?: string | null;
    dealId?: string | null;
    activityType: string;
    subject: string;
    body?: string | null;
    occurredAt?: string;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  transaction(() => {
    createCrmActivity(
      organizationId,
      { ...input, createdBy: options.userId ?? null },
      db,
    );
    if (input.customerId) {
      recordActivity(
        {
          organizationId,
          customerId: input.customerId,
          activityType: input.activityType,
          sourceApp: "crm",
          title: input.subject,
          description: input.body ?? null,
          createdBy: options.userId ?? null,
          occurredAt: input.occurredAt,
        },
        db,
      );
      updateContactLastContacted(organizationId, input.customerId, db);
    }
  }, db);
}

function updateContactLastContacted(organizationId: string, customerId: string, db: Db): void {
  db.prepare(
    "UPDATE contact_profiles SET last_contacted_at = ? WHERE organization_id = ? AND customer_id = ?",
  ).run(nowIso(), organizationId, customerId);
}

/* ------------------------------ conversations ---------------------------- */

export function startConversation(
  organizationId: string,
  input: {
    customerId?: string | null;
    channel: string;
    subject?: string | null;
    assignedUserId?: string | null;
    firstMessage?: { direction: "inbound" | "outbound"; body: string; sender?: string | null };
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): string {
  return transaction(() => {
    const conversation = createConversation(organizationId, input, db);
    if (input.firstMessage) {
      addMessage(
        conversation.id,
        {
          direction: input.firstMessage.direction,
          channel: input.channel,
          sender: input.firstMessage.sender ?? null,
          body: input.firstMessage.body,
          createdBy: options.userId ?? null,
        },
        db,
      );
      updateConversation(
        organizationId,
        conversation.id,
        { last_message_at: nowIso() },
        db,
      );
    }
    return conversation.id;
  }, db);
}

/**
 * Records a message the user typed manually. This is a local record only: no
 * WhatsApp, email or SMS provider is contacted.
 */
export function addManualMessage(
  organizationId: string,
  conversationId: string,
  input: { direction: "inbound" | "outbound"; body: string; sender?: string | null },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const conversation = getConversation(organizationId, conversationId, db);
  if (!conversation) throw new Error("Conversation not found");
  if (!input.body.trim()) throw new Error("Message body is required");
  transaction(() => {
    addMessage(
      conversationId,
      {
        direction: input.direction,
        channel: conversation.channel,
        sender: input.sender ?? null,
        body: input.body.trim(),
        createdBy: options.userId ?? null,
      },
      db,
    );
    updateConversation(organizationId, conversationId, { last_message_at: nowIso() }, db);
  }, db);
}

export function setConversationStatus(
  organizationId: string,
  conversationId: string,
  status: "open" | "pending" | "resolved",
  db: Db = getDb(),
): void {
  updateConversation(organizationId, conversationId, { status }, db);
}

export function assignConversation(
  organizationId: string,
  conversationId: string,
  assignedUserId: string | null,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getConversation(organizationId, conversationId, db)) {
    throw new Error("Conversation not found");
  }
  const assignee = assertOrganizationUser(organizationId, assignedUserId, db);
  transaction(() => {
    updateConversation(organizationId, conversationId, { assigned_user_id: assignee }, db);
    recordConversationAssignment(
      conversationId,
      { assignedUserId: assignee, assignedBy: options.userId ?? null },
      db,
    );
  }, db);
}

export function tagConversation(
  organizationId: string,
  conversationId: string,
  tagId: string,
  enabled: boolean,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getConversation(organizationId, conversationId, db)) {
    throw new Error("Conversation not found");
  }
  if (!listTags(organizationId, db).some((tag) => tag.id === tagId)) {
    throw new Error("Tag not found");
  }
  transaction(() => {
    setConversationTag(organizationId, conversationId, tagId, enabled, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "conversation.tag",
        entityType: "conversation",
        entityId: conversationId,
        metadata: { tagId, enabled },
      },
      db,
    );
  }, db);
}

export function addInternalConversationNote(
  organizationId: string,
  conversationId: string,
  body: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  const conversation = getConversation(organizationId, conversationId, db);
  if (!conversation) throw new Error("Conversation not found");
  addConversationNote(conversationId, { body, createdBy: options.userId ?? null }, db);
}

/* -------------------------------- campaigns ------------------------------ */

/**
 * Campaigns are local drafts. Audience members are planned recipients only;
 * nothing is sent and no delivery status is recorded.
 */
export function createCampaignDraft(
  organizationId: string,
  input: {
    name: string;
    channel: string;
    templateId?: string | null;
    customerIds?: string[];
    notes?: string | null;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): string {
  if (!input.name?.trim()) throw new Error("Campaign name is required");
  return transaction(() => {
    const campaign = createCampaign(
      organizationId,
      {
        name: input.name,
        channel: input.channel,
        templateId: input.templateId ?? null,
        segment: { customerIds: input.customerIds ?? [] },
        notes: input.notes ?? null,
      },
      db,
    );
    for (const customerId of input.customerIds ?? []) {
      addCampaignRecipient(campaign.id, customerId, db);
    }
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "campaign.create",
        entityType: "campaign",
        entityId: campaign.id,
      },
      db,
    );
    return campaign.id;
  }, db);
}

export function markCampaignManuallyCompleted(
  organizationId: string,
  campaignId: string,
  db: Db = getDb(),
): void {
  updateCampaignStatus(organizationId, campaignId, "completed_manual", db);
}

export function addCampaignAudienceMember(
  organizationId: string,
  campaignId: string,
  customerId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getCampaign(organizationId, campaignId, db)) throw new Error("Campaign not found");
  if (!getCustomer(organizationId, customerId, db)) throw new Error("Customer not found");
  transaction(() => {
    addCampaignRecipient(campaignId, customerId, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "campaign.audience_add",
        entityType: "campaign",
        entityId: campaignId,
        metadata: { customerId },
      },
      db,
    );
  }, db);
}

export function removeCampaignAudienceMember(
  organizationId: string,
  campaignId: string,
  customerId: string,
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): void {
  if (!getCampaign(organizationId, campaignId, db)) throw new Error("Campaign not found");
  transaction(() => {
    removeCampaignRecipient(campaignId, customerId, db);
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "campaign.audience_remove",
        entityType: "campaign",
        entityId: campaignId,
        metadata: { customerId },
      },
      db,
    );
  }, db);
}

/* ---------------------------- contact profiles --------------------------- */

/**
 * Saves the CRM-only profile of a shared customer. Fields that are not sent
 * keep their stored value, so saving the profile never clears the last-contact
 * timestamp that activities maintain.
 */
export function saveContactProfile(
  organizationId: string,
  customerId: string,
  input: {
    ownerUserId?: string | null;
    lifecycleStage?: string;
    status?: string;
    source?: string | null;
    sourceDetail?: string | null;
  },
  options: { userId?: string | null } = {},
  db: Db = getDb(),
): ContactProfileRow {
  if (!getCustomer(organizationId, customerId, db)) throw new Error("Customer not found");
  const existing = getContactProfile(organizationId, customerId, db);
  const ownerUserId =
    input.ownerUserId === undefined
      ? (existing?.owner_user_id ?? null)
      : assertOrganizationUser(organizationId, input.ownerUserId, db);

  transaction(() => {
    upsertContactProfile(
      organizationId,
      customerId,
      {
        ownerUserId,
        lifecycleStage: input.lifecycleStage ?? existing?.lifecycle_stage ?? "prospect",
        status: input.status ?? existing?.status ?? "active",
        source: input.source === undefined ? (existing?.source ?? null) : input.source,
        sourceDetail:
          input.sourceDetail === undefined ? (existing?.source_detail ?? null) : input.sourceDetail,
        lastContactedAt: existing?.last_contacted_at ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId: options.userId ?? null,
        action: "contact_profile.update",
        entityType: "customer",
        entityId: customerId,
      },
      db,
    );
  }, db);
  return getContactProfile(organizationId, customerId, db) as ContactProfileRow;
}
