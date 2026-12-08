import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, setTestDatabase, type Db } from "@/server/db/connection";
import { hashPassword } from "@/server/services/password";
import { setupOrganization } from "@/server/services/organization";
import {
  createSharedCustomer,
  importCustomersFromCsv,
} from "@/server/services/customers";
import { createUser } from "@/server/repositories/shared";
import {
  getDeal,
  getLead,
  listDealStageHistory,
  listDeals,
  listPipelineStages,
  listPipelines,
  listTasks,
} from "@/server/repositories/crm";
import {
  completeTask,
  convertLeadToCustomer,
  createDealRecord,
  createLeadRecord,
  createTaskRecord,
  moveDealToStage,
} from "@/server/services/crm";

let db: Db;

beforeEach(() => {
  db = createTestDatabase();
  setTestDatabase(db);
});

afterEach(() => {
  setTestDatabase(null);
  db.close();
});

function workspace() {
  const user = createUser({
    email: `owner${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: hashPassword("password123"),
    displayName: "Owner",
  });
  const organization = setupOrganization({
    userId: user.id,
    name: "CRM Test Co",
    currency: "USD",
    timezone: "UTC",
  });
  const pipeline = listPipelines(organization.id)[0];
  const stages = listPipelineStages(pipeline.id);
  return { user, organization, pipeline, stages };
}

describe("lead conversion", () => {
  it("creates a customer, keeps the lead link and can open a deal", () => {
    const { organization, pipeline, stages, user } = workspace();
    const lead = createLeadRecord(
      organization.id,
      {
        name: "Lead Person",
        email: "lead@example.com",
        phone: "+1 555 0000",
        source: "referral",
        status: "qualified",
      },
      { userId: user.id },
    );

    const result = convertLeadToCustomer(
      organization.id,
      lead.id,
      {
        createDeal: true,
        dealTitle: "Lead deal",
        dealValueMinor: 25000,
        pipelineId: pipeline.id,
        stageId: stages[0].id,
      },
      { userId: user.id },
    );

    expect(result.customerId).toBeTruthy();
    expect(result.dealId).toBeTruthy();
    expect(getLead(organization.id, lead.id)?.converted_customer_id).toBe(result.customerId);
    expect(getLead(organization.id, lead.id)?.status).toBe("converted");
    expect(() => convertLeadToCustomer(organization.id, lead.id)).toThrow(/already converted/);
  });

  it("reuses an existing customer instead of creating a duplicate", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, {
      name: "Existing Person",
      email: "existing@example.com",
    });
    const lead = createLeadRecord(
      organization.id,
      { name: "Existing Person", email: "existing@example.com" },
      { userId: user.id },
    );

    const result = convertLeadToCustomer(organization.id, lead.id, {}, { userId: user.id });

    expect(result.customerId).toBe(customer.id);
    expect(result.reusedExistingCustomer).toBe(true);
  });
});

describe("deals", () => {
  it("moves through stages, records history and closes as won", () => {
    const { organization, pipeline, stages, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Deal Customer" });
    const deal = createDealRecord(
      organization.id,
      {
        pipelineId: pipeline.id,
        stageId: stages[0].id,
        customerId: customer.id,
        title: "Catering",
        valueMinor: 48000,
      },
      { userId: user.id },
    );

    const negotiation = stages.find((stage) => stage.name === "Negotiation")!;
    const won = stages.find((stage) => stage.is_closed_won === 1)!;
    moveDealToStage(organization.id, deal.id, negotiation.id, { userId: user.id });
    const closed = moveDealToStage(organization.id, deal.id, won.id, {
      userId: user.id,
      outcomeReason: "Signed",
    });

    expect(closed.status).toBe("won");
    expect(closed.outcome_reason).toBe("Signed");
    expect(getDeal(organization.id, deal.id)?.stage_id).toBe(won.id);
    expect(listDealStageHistory(deal.id).length).toBeGreaterThanOrEqual(2);
    expect(listDeals(organization.id, { customerId: customer.id })).toHaveLength(1);
  });

  it("refuses a stage from another pipeline and requires a reason-free reopen", () => {
    const { organization, pipeline, stages, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Deal Customer" });
    const deal = createDealRecord(
      organization.id,
      {
        pipelineId: pipeline.id,
        stageId: stages[0].id,
        customerId: customer.id,
        title: "Deal",
        valueMinor: 1000,
      },
      { userId: user.id },
    );
    const lost = stages.find((stage) => stage.is_closed_lost === 1)!;
    moveDealToStage(organization.id, deal.id, lost.id, { userId: user.id, outcomeReason: "Budget" });

    expect(() =>
      moveDealToStage(organization.id, deal.id, stages[1].id, { userId: user.id }),
    ).toThrow(/Reopen the deal/);
  });

  it("keeps the deal linked to the shared customer", () => {
    const { organization, pipeline, stages, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Linked Customer" });
    const deal = createDealRecord(
      organization.id,
      {
        pipelineId: pipeline.id,
        stageId: stages[0].id,
        customerId: customer.id,
        title: "Linked deal",
        valueMinor: 5000,
      },
      { userId: user.id },
    );

    expect(deal.customer_id).toBe(customer.id);
    expect(listDeals(organization.id, { customerId: customer.id }).map((row) => row.id)).toContain(
      deal.id,
    );
  });
});

describe("tasks", () => {
  it("stores the due date and completes with an outcome", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Task Customer" });
    const task = createTaskRecord(
      organization.id,
      {
        title: "Call the customer",
        dueAt: "2026-06-01T09:00:00.000Z",
        priority: "high",
        customerId: customer.id,
        assignedUserId: user.id,
      },
      { userId: user.id },
    );

    expect(task.due_at).toBe("2026-06-01T09:00:00.000Z");
    expect(task.status).toBe("open");
    expect(listTasks(organization.id, { dueBefore: "2026-06-02" }).map((row) => row.id)).toContain(
      task.id,
    );

    completeTask(organization.id, task.id, { outcome: "Reached the customer" }, { userId: user.id });
    const completed = listTasks(organization.id, { status: "completed" })[0];
    expect(completed.id).toBe(task.id);
    expect(completed.outcome).toBe("Reached the customer");
    expect(completed.completed_at).toBeTruthy();
  });

  it("requires a title", () => {
    const { organization } = workspace();
    expect(() => createTaskRecord(organization.id, { title: "  " })).toThrow(/required/);
  });
});

describe("duplicate customers", () => {
  it("warns instead of silently creating a second record", () => {
    const { organization } = workspace();
    const first = createSharedCustomer(organization.id, {
      name: "Same Person",
      email: "same@example.com",
    });
    expect(first.duplicates).toHaveLength(0);

    const second = createSharedCustomer(organization.id, {
      name: "Same Person",
      email: "same@example.com",
    });
    expect(second.duplicates.map((row) => row.id)).toContain(first.customer.id);
    expect(second.customer.id).toBe(first.customer.id);
  });
});

describe("CSV import", () => {
  it("imports valid rows and reports invalid ones", () => {
    const { organization } = workspace();
    const result = importCustomersFromCsv(
      organization.id,
      [
        "name,email,phone,company,notes",
        "Valid One,one@example.com,+1 555 1000,Acme,First",
        ",missing@example.com,,,",
        "Bad Email,not-an-email,,,",
        "Valid Two,two@example.com,,,",
      ].join("\n"),
    );

    expect(result.created).toBe(2);
    expect(result.skipped).toBe(2);
    expect(result.errors.join(" ")).toMatch(/name is required/);
    expect(result.errors.join(" ")).toMatch(/not a valid email/);
  });

  it("requires a name column and skips duplicates", () => {
    const { organization } = workspace();
    expect(importCustomersFromCsv(organization.id, "email,phone\nx@example.com,").errors[0]).toMatch(
      /name/,
    );
    expect(importCustomersFromCsv(organization.id, "").errors[0]).toMatch(/empty/);

    createSharedCustomer(organization.id, { name: "Dup", email: "dup@example.com" });
    const result = importCustomersFromCsv(
      organization.id,
      "name,email\nDup,dup@example.com\nFresh,fresh@example.com",
    );
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
  });
});
