"use server";

import { requireOrganization } from "@/server/session";
import {
  addCampaignAudienceMember,
  addDealLineItem,
  addInternalConversationNote,
  addManualMessage,
  assignConversation,
  assignTask,
  completeTask,
  convertLeadToCustomer,
  createCampaignDraft,
  createDealRecord,
  createInvoiceFromDeal,
  createLeadRecord,
  createQuotationFromDeal,
  createTaskRecord,
  LEAD_STATUSES,
  logCrmActivity,
  markCampaignManuallyCompleted,
  moveDealToStage,
  removeCampaignAudienceMember,
  saveContactProfile,
  setConversationStatus,
  setDealOwner,
  setLeadStatus,
  startConversation,
  tagConversation,
  updateLeadDetails,
} from "@/server/services/crm";
import {
  createCustomFieldDefinition,
  createPipeline,
  createPipelineStage,
  createTag,
  listPipelineStages,
  setCustomerTag,
  setCustomFieldValue,
} from "@/server/repositories/crm";
import {
  createAutomationRule,
  createMessageTemplate,
  setAutomationRuleEnabled,
} from "@/server/repositories/crm-comms";
import {
  AUTOMATION_TRIGGERS,
  EXTERNAL_AUTOMATION_ACTIONS,
  LOCAL_AUTOMATION_ACTIONS,
} from "@/server/services/automation";
import { parseMoneyToMinor } from "@/lib/money";
import { parseQuantityToMilli } from "@/lib/quantity";
import {
  checkbox,
  done,
  fail,
  integer,
  optional,
  returnTo,
  text,
  values,
} from "./common";

export async function createLeadAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/leads");
  try {
    createLeadRecord(
      organization.id,
      {
        name: text(formData, "name"),
        email: optional(formData, "email"),
        phone: optional(formData, "phone"),
        companyName: optional(formData, "companyName"),
        companyId: optional(formData, "companyId"),
        source: optional(formData, "source"),
        interest: optional(formData, "interest"),
        status: text(formData, "status") || "new",
        ownerUserId: optional(formData, "ownerUserId"),
        priority: text(formData, "priority") || "medium",
        notes: optional(formData, "notes"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Lead added");
}

export async function updateLeadAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/leads");
  try {
    const input: Parameters<typeof updateLeadDetails>[2] = {
      ownerUserId: optional(formData, "ownerUserId"),
    };
    if (formData.has("name")) input.name = text(formData, "name");
    if (formData.has("email")) input.email = optional(formData, "email");
    if (formData.has("phone")) input.phone = optional(formData, "phone");
    if (formData.has("companyName")) input.companyName = optional(formData, "companyName");
    if (formData.has("companyId")) input.companyId = optional(formData, "companyId");
    if (formData.has("source")) input.source = optional(formData, "source");
    if (formData.has("interest")) input.interest = optional(formData, "interest");
    if (formData.has("priority")) input.priority = text(formData, "priority") || "medium";
    if (formData.has("notes")) input.notes = optional(formData, "notes");
    updateLeadDetails(organization.id, text(formData, "leadId"), input, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Lead updated");
}

export async function setLeadStatusAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/leads");
  try {
    const status = text(formData, "status") as (typeof LEAD_STATUSES)[number];
    if (!LEAD_STATUSES.includes(status)) throw new Error("Unknown lead status");
    setLeadStatus(organization.id, text(formData, "leadId"), status, { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Lead updated");
}

export async function convertLeadAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/leads");
  let target = back;
  let notice = "Lead converted";
  try {
    const createDeal = checkbox(formData, "createDeal");
    const dealValue = text(formData, "dealValue");
    const result = convertLeadToCustomer(
      organization.id,
      text(formData, "leadId"),
      {
        createDeal,
        dealTitle: text(formData, "dealTitle") || undefined,
        dealValueMinor: dealValue
          ? parseMoneyToMinor(dealValue, organization.currency)
          : undefined,
        pipelineId: optional(formData, "pipelineId") ?? undefined,
        stageId: optional(formData, "stageId") ?? undefined,
      },
      { userId: user.id },
    );
    target = `/crm/contacts/${result.customerId}`;
    if (result.reusedExistingCustomer) {
      notice = "Lead linked to the existing shared customer";
    }
  } catch (error) {
    fail(back, error);
  }
  done(target, notice);
}

export async function createDealAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/deals");
  try {
    createDealRecord(
      organization.id,
      {
        pipelineId: text(formData, "pipelineId"),
        stageId: optional(formData, "stageId") ?? undefined,
        customerId: optional(formData, "customerId"),
        companyId: optional(formData, "companyId"),
        title: text(formData, "title"),
        valueMinor: parseMoneyToMinor(text(formData, "value") || "0", organization.currency),
        expectedCloseDate: optional(formData, "expectedCloseDate"),
        ownerUserId: optional(formData, "ownerUserId"),
        notes: optional(formData, "notes"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Deal created");
}

export async function setDealOwnerAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const dealId = text(formData, "dealId");
  const back = returnTo(formData, `/crm/deals/${dealId}`);
  try {
    setDealOwner(organization.id, dealId, optional(formData, "ownerUserId"), { userId: user.id });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Deal owner updated");
}

export async function moveDealAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/deals");
  try {
    moveDealToStage(organization.id, text(formData, "dealId"), text(formData, "stageId"), {
      userId: user.id,
      outcomeReason: optional(formData, "outcomeReason"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Deal moved");
}

export async function addDealLineItemAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const dealId = text(formData, "dealId");
  const back = returnTo(formData, `/crm/deals/${dealId}`);
  try {
    addDealLineItem(organization.id, dealId, {
      productServiceId: optional(formData, "productServiceId"),
      description: text(formData, "description"),
      quantityMilli: parseQuantityToMilli(text(formData, "quantity") || "1"),
      unitPriceMinor: parseMoneyToMinor(
        text(formData, "unitPrice") || "0",
        organization.currency,
      ),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Line item added to the deal");
}

export async function createDocumentFromDealAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const dealId = text(formData, "dealId");
  const back = returnTo(formData, `/crm/deals/${dealId}`);
  let target = back;
  try {
    if (text(formData, "documentType") === "invoice") {
      const invoice = createInvoiceFromDeal(organization.id, dealId, { userId: user.id });
      target = `/invoicer/invoices/${invoice.id}`;
    } else {
      const quotation = createQuotationFromDeal(organization.id, dealId, { userId: user.id });
      target = `/invoicer/quotations/${quotation.id}`;
    }
  } catch (error) {
    fail(back, error);
  }
  done(target, "Draft created in Invoicer. Review it before issuing.");
}

export async function createTaskAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/tasks");
  try {
    const dueDate = text(formData, "dueDate");
    createTaskRecord(
      organization.id,
      {
        title: text(formData, "title"),
        description: optional(formData, "description"),
        taskType: text(formData, "taskType") || "follow_up",
        dueAt: dueDate ? `${dueDate}T09:00:00.000Z` : null,
        priority: text(formData, "priority") || "medium",
        assignedUserId: optional(formData, "assignedUserId"),
        customerId: optional(formData, "customerId"),
        leadId: optional(formData, "leadId"),
        companyId: optional(formData, "companyId"),
        dealId: optional(formData, "dealId"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Task added");
}

export async function assignTaskAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/tasks");
  try {
    assignTask(
      organization.id,
      text(formData, "taskId"),
      optional(formData, "assignedUserId"),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Task assigned");
}

export async function completeTaskAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/tasks");
  try {
    completeTask(
      organization.id,
      text(formData, "taskId"),
      { outcome: optional(formData, "outcome") },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Task completed");
}

export async function logActivityAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/tasks");
  try {
    logCrmActivity(
      organization.id,
      {
        customerId: optional(formData, "customerId"),
        leadId: optional(formData, "leadId"),
        dealId: optional(formData, "dealId"),
        activityType: text(formData, "activityType") || "note",
        subject: text(formData, "subject"),
        body: optional(formData, "body"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Activity logged");
}

export async function startConversationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/inbox");
  let target = back;
  try {
    const firstMessage = text(formData, "body");
    const conversationId = startConversation(
      organization.id,
      {
        customerId: optional(formData, "customerId"),
        channel: text(formData, "channel") || "manual",
        subject: optional(formData, "subject"),
        firstMessage: firstMessage
          ? {
              direction: (text(formData, "direction") === "inbound" ? "inbound" : "outbound") as
                | "inbound"
                | "outbound",
              body: firstMessage,
              sender: optional(formData, "sender"),
            }
          : undefined,
      },
      { userId: user.id },
    );
    target = `/crm/inbox/${conversationId}`;
  } catch (error) {
    fail(back, error);
  }
  done(target, "Conversation recorded");
}

export async function addMessageAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const conversationId = text(formData, "conversationId");
  const back = returnTo(formData, `/crm/inbox/${conversationId}`);
  try {
    addManualMessage(
      organization.id,
      conversationId,
      {
        direction: (text(formData, "direction") === "inbound" ? "inbound" : "outbound") as
          | "inbound"
          | "outbound",
        body: text(formData, "body"),
        sender: optional(formData, "sender"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Message recorded. Nothing was sent to an external provider.");
}

export async function setConversationStatusAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const conversationId = text(formData, "conversationId");
  const back = returnTo(formData, `/crm/inbox/${conversationId}`);
  try {
    const status = text(formData, "status");
    if (!["open", "pending", "resolved"].includes(status)) {
      throw new Error("Unknown conversation status");
    }
    setConversationStatus(
      organization.id,
      conversationId,
      status as "open" | "pending" | "resolved",
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Conversation updated");
}

export async function assignConversationAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const conversationId = text(formData, "conversationId");
  const back = returnTo(formData, `/crm/inbox/${conversationId}`);
  try {
    assignConversation(organization.id, conversationId, optional(formData, "assignedUserId"), {
      userId: user.id,
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Conversation assigned");
}

export async function addConversationNoteAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const conversationId = text(formData, "conversationId");
  const back = returnTo(formData, `/crm/inbox/${conversationId}`);
  try {
    addInternalConversationNote(organization.id, conversationId, text(formData, "body"), {
      userId: user.id,
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Internal note added");
}

export async function setConversationTagAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const conversationId = text(formData, "conversationId");
  const back = returnTo(formData, `/crm/inbox/${conversationId}`);
  try {
    tagConversation(
      organization.id,
      conversationId,
      text(formData, "tagId"),
      checkbox(formData, "enabled"),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Conversation tags updated");
}

export async function createTemplateAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/campaigns");
  try {
    const name = text(formData, "name");
    const body = text(formData, "body");
    if (!name) throw new Error("Template name is required");
    if (!body) throw new Error("Template body is required");
    createMessageTemplate(organization.id, {
      name,
      channel: text(formData, "channel") || "email",
      subject: optional(formData, "subject"),
      body,
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Template saved");
}

export async function createCampaignAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const back = returnTo(formData, "/crm/campaigns");
  try {
    createCampaignDraft(
      organization.id,
      {
        name: text(formData, "name"),
        channel: text(formData, "channel") || "email",
        templateId: optional(formData, "templateId"),
        customerIds: values(formData, "customerIds"),
        notes: optional(formData, "notes"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Campaign draft saved. No messages were sent.");
}

export async function completeCampaignAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/campaigns");
  try {
    markCampaignManuallyCompleted(organization.id, text(formData, "campaignId"));
  } catch (error) {
    fail(back, error);
  }
  done(back, "Campaign marked as manually completed");
}

export async function addCampaignAudienceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const campaignId = text(formData, "campaignId");
  const back = returnTo(formData, `/crm/campaigns/${campaignId}`);
  try {
    addCampaignAudienceMember(
      organization.id,
      campaignId,
      text(formData, "customerId"),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Planned recipient added. Nothing was sent.");
}

export async function removeCampaignAudienceAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const campaignId = text(formData, "campaignId");
  const back = returnTo(formData, `/crm/campaigns/${campaignId}`);
  try {
    removeCampaignAudienceMember(
      organization.id,
      campaignId,
      text(formData, "customerId"),
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Planned recipient removed");
}

export async function createAutomationRuleAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/automations");
  try {
    const name = text(formData, "name");
    const trigger = text(formData, "triggerType");
    const action = text(formData, "actionType");
    if (!name) throw new Error("Rule name is required");
    if (!AUTOMATION_TRIGGERS.includes(trigger as (typeof AUTOMATION_TRIGGERS)[number])) {
      throw new Error("Choose a trigger");
    }
    const known = [...LOCAL_AUTOMATION_ACTIONS, ...EXTERNAL_AUTOMATION_ACTIONS];
    if (!known.includes(action as (typeof known)[number])) throw new Error("Choose an action");

    const config: Record<string, unknown> = {};
    const title = text(formData, "taskTitle");
    const tagName = text(formData, "tagName");
    const activityTitle = text(formData, "activityTitle");
    const dueInDays = text(formData, "dueInDays");
    if (title) config.title = title;
    if (tagName) config.tagName = tagName;
    if (activityTitle) config.activityTitle = activityTitle;
    if (dueInDays) config.dueInDays = integer(formData, "dueInDays", 1);

    createAutomationRule(organization.id, {
      name,
      triggerType: trigger,
      actionType: action,
      actionConfig: config,
      isEnabled: checkbox(formData, "isEnabled"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Automation rule saved");
}

export async function toggleAutomationRuleAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/automations");
  try {
    setAutomationRuleEnabled(
      organization.id,
      text(formData, "ruleId"),
      checkbox(formData, "isEnabled"),
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Automation rule updated");
}

export async function createPipelineAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/settings");
  try {
    const name = text(formData, "name");
    if (!name) throw new Error("Pipeline name is required");
    createPipeline(organization.id, { name, isDefault: checkbox(formData, "isDefault") });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Pipeline created. Add stages to use it.");
}

export async function createPipelineStageAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/settings");
  try {
    const pipelineId = text(formData, "pipelineId");
    const name = text(formData, "name");
    if (!name) throw new Error("Stage name is required");
    const position = listPipelineStages(pipelineId).length;
    createPipelineStage(pipelineId, {
      name,
      position,
      winProbability: integer(formData, "winProbability", 0),
      isClosedWon: checkbox(formData, "isClosedWon"),
      isClosedLost: checkbox(formData, "isClosedLost"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Stage added");
}

export async function createTagAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/settings");
  try {
    const name = text(formData, "name");
    if (!name) throw new Error("Tag name is required");
    createTag(organization.id, { name, color: optional(formData, "color") });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Tag created");
}

export async function setCustomerTagAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const customerId = text(formData, "customerId");
  const back = returnTo(formData, `/crm/contacts/${customerId}`);
  try {
    setCustomerTag(
      organization.id,
      customerId,
      text(formData, "tagId"),
      checkbox(formData, "enabled"),
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Tags updated");
}

export async function updateContactProfileAction(formData: FormData): Promise<void> {
  const { organization, user } = await requireOrganization();
  const customerId = text(formData, "customerId");
  const back = returnTo(formData, `/crm/contacts/${customerId}`);
  try {
    saveContactProfile(
      organization.id,
      customerId,
      {
        ownerUserId: optional(formData, "ownerUserId"),
        lifecycleStage: text(formData, "lifecycleStage") || "prospect",
        status: text(formData, "status") || "active",
        source: optional(formData, "source"),
        sourceDetail: optional(formData, "sourceDetail"),
      },
      { userId: user.id },
    );
  } catch (error) {
    fail(back, error);
  }
  done(back, "Contact profile saved");
}

export async function createCustomFieldAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const back = returnTo(formData, "/crm/settings");
  try {
    const label = text(formData, "label");
    if (!label) throw new Error("Field label is required");
    const fieldKey = text(formData, "fieldKey") || label.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    createCustomFieldDefinition(organization.id, {
      entityType: text(formData, "entityType") || "customer",
      fieldKey,
      label,
      fieldType: text(formData, "fieldType") || "text",
      options: values(formData, "options"),
      isRequired: checkbox(formData, "isRequired"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Custom field added");
}

export async function setCustomFieldValueAction(formData: FormData): Promise<void> {
  const { organization } = await requireOrganization();
  const entityId = text(formData, "entityId");
  const back = returnTo(formData, `/crm/contacts/${entityId}`);
  try {
    setCustomFieldValue(organization.id, {
      definitionId: text(formData, "definitionId"),
      entityType: text(formData, "entityType") || "customer",
      entityId,
      value: text(formData, "value"),
    });
  } catch (error) {
    fail(back, error);
  }
  done(back, "Custom field saved");
}
