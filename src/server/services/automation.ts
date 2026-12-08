import { getDb, type Db } from "@/server/db/connection";
import { addDays, nowIso, todayDateString } from "@/lib/date";
import { recordActivity } from "@/server/repositories/shared";
import {
  createTag,
  createTask,
  listTags,
  setCustomerTag,
} from "@/server/repositories/crm";
import {
  listAutomationRules,
  recordAutomationRun,
} from "@/server/repositories/crm-comms";

export const AUTOMATION_TRIGGERS = [
  "lead_created",
  "deal_stage_changed",
  "task_due",
  "invoice_paid",
  "invoice_overdue",
  "review_received",
  "complaint_flagged",
] as const;

export const LOCAL_AUTOMATION_ACTIONS = [
  "create_task",
  "add_tag",
  "create_activity",
] as const;

/** Actions that require a backend. They are never faked as successful. */
export const EXTERNAL_AUTOMATION_ACTIONS = [
  "send_message",
  "call_webhook",
  "trigger_ai_workflow",
] as const;

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export interface AutomationEvent {
  organizationId: string;
  trigger: AutomationTrigger;
  entityType: string;
  entityId: string;
  customerId?: string | null;
  userId?: string | null;
  context?: Record<string, unknown>;
}

interface RuleConfig {
  title?: string;
  dueInDays?: number;
  priority?: string;
  tagName?: string;
  activityTitle?: string;
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * Executes the enabled local automation rules for an event. Only in-app
 * actions run; external actions are recorded as skipped with an explicit
 * reason so the UI never implies a message was sent.
 */
export function runAutomations(event: AutomationEvent, db: Db = getDb()): void {
  const rules = listAutomationRules(event.organizationId, db).filter(
    (rule) => rule.trigger_type === event.trigger && rule.is_enabled === 1,
  );

  for (const rule of rules) {
    try {
      const config = parseJson<RuleConfig>(rule.action_config_json) ?? {};
      switch (rule.action_type) {
        case "create_task": {
          const dueAt = config.dueInDays
            ? `${addDays(todayDateString(), config.dueInDays)}T09:00:00.000Z`
            : null;
          createTask(
            event.organizationId,
            {
              title: config.title ?? `Follow up: ${event.entityType}`,
              description: `Created by automation "${rule.name}".`,
              taskType: "follow_up",
              dueAt,
              priority: config.priority ?? "medium",
              customerId: event.customerId ?? null,
              assignedUserId: event.userId ?? null,
            },
            db,
          );
          break;
        }
        case "add_tag": {
          if (!event.customerId || !config.tagName) {
            throw new Error("add_tag needs a customer and a tag name");
          }
          const existing = listTags(event.organizationId, db).find(
            (tag) => tag.name.toLowerCase() === config.tagName!.toLowerCase(),
          );
          const tag = existing ?? createTag(event.organizationId, { name: config.tagName }, db);
          setCustomerTag(event.organizationId, event.customerId, tag.id, true, db);
          break;
        }
        case "create_activity": {
          recordActivity(
            {
              organizationId: event.organizationId,
              customerId: event.customerId ?? null,
              activityType: "automation",
              sourceApp: "crm",
              title: config.activityTitle ?? `Automation "${rule.name}" ran`,
              entityType: event.entityType,
              entityId: event.entityId,
              createdBy: event.userId ?? null,
              occurredAt: nowIso(),
            },
            db,
          );
          break;
        }
        default: {
          recordAutomationRun(
            {
              organizationId: event.organizationId,
              ruleId: rule.id,
              triggerEntityType: event.entityType,
              triggerEntityId: event.entityId,
              status: "skipped",
              error: `Action "${rule.action_type}" needs a backend service and did not run.`,
            },
            db,
          );
          continue;
        }
      }
      recordAutomationRun(
        {
          organizationId: event.organizationId,
          ruleId: rule.id,
          triggerEntityType: event.entityType,
          triggerEntityId: event.entityId,
          status: "success",
        },
        db,
      );
    } catch (error) {
      recordAutomationRun(
        {
          organizationId: event.organizationId,
          ruleId: rule.id,
          triggerEntityType: event.entityType,
          triggerEntityId: event.entityId,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        },
        db,
      );
    }
  }
}
