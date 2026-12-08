import { getDb, transaction, type Db } from "@/server/db/connection";
import { nowIso, todayDateString } from "@/lib/date";
import { multiplyByQuantity } from "@/lib/money";
import {
  findDuplicateCustomers,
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
  getConversation,
  recordConversationAssignment,
  updateCampaignStatus,
  updateConversation,
} from "@/server/repositories/crm-comms";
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

export function createLeadRecord(
  organizationId: string,
  input: {
    name: string;
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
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
  return transaction(() => {
    const lead = createLead(organizationId, input, db);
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
        ownerUserId: input.ownerUserId ?? null,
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
  return transaction(() => {
    const task = createTask(organizationId, input, db);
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
  transaction(() => {
    updateConversation(organizationId, conversationId, { assigned_user_id: assignedUserId }, db);
    recordConversationAssignment(
      conversationId,
      { assignedUserId, assignedBy: options.userId ?? null },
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
