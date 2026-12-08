import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, setTestDatabase, type Db } from "@/server/db/connection";
import { hashPassword } from "@/server/services/password";
import { setupOrganization } from "@/server/services/organization";
import { createSharedCustomer, updateSharedCustomer } from "@/server/services/customers";
import { createCompanyRecord, getCompanyDetail } from "@/server/services/companies";
import {
  countCustomers,
  createUser,
  getCustomer,
  listCustomers,
} from "@/server/repositories/shared";
import {
  createTag,
  getContactProfile,
  getLead,
  getTask,
  listDeals,
  listPipelineStages,
  listPipelines,
  listTasks,
} from "@/server/repositories/crm";
import {
  getCampaign,
  listCampaignAudience,
  listConversationTags,
} from "@/server/repositories/crm-comms";
import {
  addCampaignAudienceMember,
  assignTask,
  createCampaignDraft,
  createDealRecord,
  createLeadRecord,
  createTaskRecord,
  logCrmActivity,
  removeCampaignAudienceMember,
  saveContactProfile,
  setDealOwner,
  startConversation,
  tagConversation,
  updateLeadDetails,
} from "@/server/services/crm";
import {
  attachmentPath,
  openAttachment,
  removeAttachment,
  saveAttachment,
} from "@/server/services/attachments";
import { listAttachments } from "@/server/repositories/attachments";
import { searchWorkspace } from "@/server/repositories/search";
import { countNotifications, listNotifications } from "@/server/services/notifications";
import { renderTemplate } from "@/lib/template";
import { createInvoice, issueInvoice } from "@/server/services/invoicer";
import { createReviewRequest, generateReviewLink } from "@/server/services/reviews";
import { todayDateString } from "@/lib/date";

let db: Db;
let filesDir: string;

beforeEach(() => {
  db = createTestDatabase();
  setTestDatabase(db);
  filesDir = fs.mkdtempSync(path.join(os.tmpdir(), "bezos-files-"));
  process.env.BEZOS_FILES_DIR = filesDir;
});

afterEach(() => {
  setTestDatabase(null);
  db.close();
  delete process.env.BEZOS_FILES_DIR;
  fs.rmSync(filesDir, { recursive: true, force: true });
});

function workspace(name = "Phase Two Co") {
  const user = createUser({
    email: `owner${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: hashPassword("password123"),
    displayName: `${name} owner`,
  });
  const organization = setupOrganization({
    userId: user.id,
    name,
    currency: "USD",
    timezone: "UTC",
  });
  const pipeline = listPipelines(organization.id)[0];
  const stages = listPipelineStages(pipeline.id);
  return { user, organization, pipeline, stages };
}

describe("companies", () => {
  it("links a contact to a company and keeps the link when the field is absent", () => {
    const { organization } = workspace();
    const company = createCompanyRecord(organization.id, { name: "Acme Roasters" });
    const { customer } = createSharedCustomer(organization.id, {
      name: "Linked Contact",
      companyId: company.id,
    });
    expect(customer.company_id).toBe(company.id);

    updateSharedCustomer(organization.id, customer.id, { name: "Linked Contact Renamed" });
    expect(getCustomer(organization.id, customer.id)?.company_id).toBe(company.id);

    expect(() =>
      createSharedCustomer(organization.id, { name: "Other", companyId: "cmp_missing" }),
    ).toThrow(/company does not exist/i);
  });

  it("gathers contacts, leads and the shared timeline of one company", () => {
    const { organization, user } = workspace();
    const company = createCompanyRecord(organization.id, { name: "Gather Co" });
    const { customer } = createSharedCustomer(organization.id, {
      name: "Company Contact",
      companyId: company.id,
    });
    const lead = createLeadRecord(
      organization.id,
      { name: "Company Lead", companyId: company.id },
      { userId: user.id },
    );
    logCrmActivity(
      organization.id,
      { customerId: customer.id, activityType: "call", subject: "Intro call" },
      { userId: user.id },
    );

    const detail = getCompanyDetail(organization.id, company.id);
    expect(detail?.contacts.map((row) => row.id)).toContain(customer.id);
    expect(detail?.leads.map((row) => row.id)).toContain(lead.id);
    expect(detail?.activities.some((activity) => activity.title === "Intro call")).toBe(true);
    expect(getCompanyDetail(organization.id, "cmp_missing")).toBeNull();
  });
});

describe("ownership", () => {
  it("only accepts owners and assignees who belong to the organization", () => {
    const first = workspace("First Co");
    const second = workspace("Second Co");

    const lead = createLeadRecord(first.organization.id, { name: "Owned Lead" });
    expect(() =>
      updateLeadDetails(first.organization.id, lead.id, { ownerUserId: second.user.id }),
    ).toThrow(/not a member/);

    const task = createTaskRecord(first.organization.id, { title: "Owned task" });
    expect(() => assignTask(first.organization.id, task.id, second.user.id)).toThrow(
      /not a member/,
    );

    const deal = createDealRecord(first.organization.id, {
      pipelineId: first.pipeline.id,
      stageId: first.stages[0].id,
      title: "Owned deal",
      valueMinor: 1000,
    });
    expect(() => setDealOwner(first.organization.id, deal.id, second.user.id)).toThrow(
      /not a member/,
    );

    assignTask(first.organization.id, task.id, first.user.id, { userId: first.user.id });
    expect(getTask(first.organization.id, task.id)?.assigned_user_id).toBe(first.user.id);
    setDealOwner(first.organization.id, deal.id, first.user.id, { userId: first.user.id });
    expect(listDeals(first.organization.id, { ownerUserId: first.user.id })).toHaveLength(1);
  });

  it("patches only the lead fields that were sent", () => {
    const { organization, user } = workspace();
    const lead = createLeadRecord(
      organization.id,
      { name: "Lead", email: "lead@example.com", notes: "Keep me" },
      { userId: user.id },
    );

    updateLeadDetails(organization.id, lead.id, { name: "Lead renamed" }, { userId: user.id });

    const stored = getLead(organization.id, lead.id);
    expect(stored?.name).toBe("Lead renamed");
    expect(stored?.email).toBe("lead@example.com");
    expect(stored?.notes).toBe("Keep me");
  });

  it("filters deals by owner and expected close date", () => {
    const { organization, user, pipeline, stages } = workspace();
    createDealRecord(organization.id, {
      pipelineId: pipeline.id,
      stageId: stages[0].id,
      title: "Dated deal",
      valueMinor: 1000,
      expectedCloseDate: "2026-06-15",
      ownerUserId: user.id,
    });

    expect(listDeals(organization.id, { ownerUserId: user.id })).toHaveLength(1);
    expect(
      listDeals(organization.id, { closeFrom: "2026-06-01", closeTo: "2026-06-30" }),
    ).toHaveLength(1);
    expect(listDeals(organization.id, { closeFrom: "2026-07-01" })).toHaveLength(0);
    expect(listDeals(organization.id, { ownerUserId: "usr_missing" })).toHaveLength(0);
  });
});

describe("contact list", () => {
  it("sorts, paginates and filters the shared customer list", () => {
    const { organization, user } = workspace();
    const company = createCompanyRecord(organization.id, { name: "Filter Co" });
    const names = ["Alpha", "Bravo", "Charlie", "Delta"];
    const created = names.map((name) =>
      createSharedCustomer(organization.id, { name }).customer,
    );
    const owner = created[0];

    saveContactProfile(
      organization.id,
      owner.id,
      { ownerUserId: user.id, lifecycleStage: "customer", status: "active" },
      { userId: user.id },
    );
    updateSharedCustomer(organization.id, created[1].id, {
      name: created[1].name,
      companyId: company.id,
    });

    expect(countCustomers(organization.id)).toBe(4);
    expect(listCustomers(organization.id, { sort: "name" }).map((row) => row.name)).toEqual(names);
    expect(
      listCustomers(organization.id, { sort: "name", limit: 2, offset: 2 }).map((row) => row.name),
    ).toEqual(["Charlie", "Delta"]);
    expect(listCustomers(organization.id, { companyId: company.id }).map((row) => row.id)).toEqual([
      created[1].id,
    ]);
    expect(listCustomers(organization.id, { ownerUserId: user.id }).map((row) => row.id)).toEqual([
      owner.id,
    ]);
    expect(
      listCustomers(organization.id, { lifecycleStage: "customer" }).map((row) => row.id),
    ).toEqual([owner.id]);
    expect(countCustomers(organization.id, { search: "char" })).toBe(1);
  });

  it("keeps the last-contact timestamp when the profile is saved again", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Profile Person" });
    saveContactProfile(
      organization.id,
      customer.id,
      { lifecycleStage: "prospect", status: "active" },
      { userId: user.id },
    );
    logCrmActivity(
      organization.id,
      { customerId: customer.id, activityType: "call", subject: "Called" },
      { userId: user.id },
    );
    const contactedAt = getContactProfile(organization.id, customer.id)?.last_contacted_at;
    expect(contactedAt).toBeTruthy();

    saveContactProfile(
      organization.id,
      customer.id,
      { ownerUserId: user.id, lifecycleStage: "customer", status: "active" },
      { userId: user.id },
    );

    const profile = getContactProfile(organization.id, customer.id);
    expect(profile?.last_contacted_at).toBe(contactedAt);
    expect(profile?.lifecycle_stage).toBe("customer");
    expect(profile?.owner_user_id).toBe(user.id);
  });
});

describe("inbox", () => {
  it("tags and untags a conversation", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Inbox Contact" });
    const conversationId = startConversation(
      organization.id,
      { customerId: customer.id, channel: "manual", subject: "Question" },
      { userId: user.id },
    );
    const tag = createTag(organization.id, { name: "VIP" });

    tagConversation(organization.id, conversationId, tag.id, true, { userId: user.id });
    expect(listConversationTags(conversationId).map((row) => row.id)).toEqual([tag.id]);

    tagConversation(organization.id, conversationId, tag.id, false, { userId: user.id });
    expect(listConversationTags(conversationId)).toEqual([]);

    expect(() => tagConversation(organization.id, conversationId, "tag_missing", true)).toThrow(
      /Tag not found/,
    );
  });
});

describe("campaign audience", () => {
  it("plans recipients without sending anything", () => {
    const { organization, user } = workspace();
    const campaignId = createCampaignDraft(
      organization.id,
      { name: "Spring note", channel: "email", customerIds: [] },
      { userId: user.id },
    );
    const { customer } = createSharedCustomer(organization.id, { name: "Audience Contact" });

    addCampaignAudienceMember(organization.id, campaignId, customer.id, { userId: user.id });
    addCampaignAudienceMember(organization.id, campaignId, customer.id, { userId: user.id });
    expect(listCampaignAudience(campaignId).map((row) => row.customer_id)).toEqual([customer.id]);
    expect(getCampaign(organization.id, campaignId)?.status).toBe("draft");

    removeCampaignAudienceMember(organization.id, campaignId, customer.id, { userId: user.id });
    expect(listCampaignAudience(campaignId)).toHaveLength(0);

    expect(() =>
      addCampaignAudienceMember(organization.id, campaignId, "cus_missing", { userId: user.id }),
    ).toThrow(/Customer not found/);
  });

  it("renders a stored template for each planned recipient", () => {
    expect(
      renderTemplate("Hi {{name}}, write to {{email}}", {
        name: "Priya",
        email: "priya@example.com",
      }),
    ).toBe("Hi Priya, write to priya@example.com");
    expect(renderTemplate("Company: {{company}}", { name: "Priya" })).toBe("Company: ");
    expect(renderTemplate("{{ name }} spaced", { name: "Priya" })).toBe("Priya spaced");
    expect(renderTemplate("{{unknown}} stays", { name: "Priya" })).toBe("{{unknown}} stays");
  });
});

describe("attachments", () => {
  it("stores a file locally, reads it back and deletes it", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Attachment Contact" });

    const saved = saveAttachment(
      organization.id,
      {
        entityType: "customer",
        entityId: customer.id,
        fileName: "notes.txt",
        mimeType: "text/plain",
        bytes: new TextEncoder().encode("hello"),
      },
      { userId: user.id },
    );

    expect(listAttachments(organization.id, "customer", customer.id)).toHaveLength(1);
    const opened = openAttachment(organization.id, saved.id);
    expect(fs.readFileSync(opened.absolutePath, "utf8")).toBe("hello");

    removeAttachment(organization.id, saved.id, { userId: user.id });
    expect(listAttachments(organization.id, "customer", customer.id)).toHaveLength(0);
    expect(fs.existsSync(opened.absolutePath)).toBe(false);
    expect(() => openAttachment(organization.id, saved.id)).toThrow(/Attachment not found/);
  });

  it("refuses unsupported record types, empty files and paths outside the files directory", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Guarded Contact" });

    expect(() =>
      saveAttachment(
        organization.id,
        {
          entityType: "invoice",
          entityId: customer.id,
          fileName: "x.txt",
          bytes: new Uint8Array([1]),
        },
        { userId: user.id },
      ),
    ).toThrow(/cannot be attached/);

    expect(() =>
      saveAttachment(
        organization.id,
        {
          entityType: "customer",
          entityId: customer.id,
          fileName: "x.txt",
          bytes: new Uint8Array(),
        },
        { userId: user.id },
      ),
    ).toThrow(/empty/);

    expect(() => attachmentPath("../escape.txt")).toThrow(/outside the local files directory/);
  });
});

describe("search", () => {
  it("finds records of one organization only", () => {
    const first = workspace("Search Co");
    const second = workspace("Other Co");
    const { customer } = createSharedCustomer(first.organization.id, {
      name: "Searchable Person",
      email: "searchable@example.com",
    });

    const hits = searchWorkspace(first.organization.id, "Searchable");
    expect(hits.some((hit) => hit.kind === "customer" && hit.id === customer.id)).toBe(true);
    expect(searchWorkspace(second.organization.id, "Searchable")).toEqual([]);
    expect(searchWorkspace(first.organization.id, "s")).toEqual([]);
  });
});

describe("notifications", () => {
  it("derives notifications from stored invoices, tasks and review requests", () => {
    const { organization, user } = workspace();
    const { customer } = createSharedCustomer(organization.id, { name: "Notify Customer" });
    const today = todayDateString(organization.timezone);

    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2020-01-01",
      dueDate: "2020-01-15",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 10000 }],
    });
    issueInvoice(organization.id, invoice.id);
    createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2020-01-01",
      dueDate: "2020-01-15",
      lines: [{ description: "Draft item", quantityMilli: 1000, unitPriceMinor: 10000 }],
    });
    createTaskRecord(
      organization.id,
      { title: "Overdue task", dueAt: "2020-01-01T09:00:00.000Z" },
      { userId: user.id },
    );
    createTaskRecord(
      organization.id,
      { title: "Today task", dueAt: `${today}T09:00:00.000Z` },
      { userId: user.id },
    );
    const request = createReviewRequest(organization.id, {
      customerId: customer.id,
      entities: [{ displayName: "Item", entityType: "other" }],
    });
    generateReviewLink(organization.id, request.id);

    const notifications = listNotifications(organization.id, organization.timezone);

    expect(notifications.filter((item) => item.kind === "invoice_overdue")).toHaveLength(1);
    expect(
      notifications.some(
        (item) => item.kind === "task_overdue" && item.title.includes("Overdue task"),
      ),
    ).toBe(true);
    expect(
      notifications.some(
        (item) => item.kind === "task_due_today" && item.title.includes("Today task"),
      ),
    ).toBe(true);
    expect(notifications.some((item) => item.kind === "review_awaiting")).toBe(true);
    expect(countNotifications(organization.id, organization.timezone)).toBe(notifications.length);
  });
});

describe("task views", () => {
  it("separates overdue, due-today and upcoming tasks", () => {
    const { organization, user } = workspace();
    const today = todayDateString(organization.timezone);
    const dayStart = `${today}T00:00:00.000Z`;
    const dayEnd = `${today}T23:59:59.999Z`;

    createTaskRecord(
      organization.id,
      { title: "Past", dueAt: "2020-01-01T09:00:00.000Z" },
      { userId: user.id },
    );
    createTaskRecord(organization.id, { title: "Now", dueAt: `${today}T09:00:00.000Z` }, { userId: user.id });
    createTaskRecord(
      organization.id,
      { title: "Later", dueAt: "2099-01-01T09:00:00.000Z" },
      { userId: user.id },
    );

    const overdue = listTasks(organization.id, { status: "open", dueBefore: dayStart });
    const dueToday = listTasks(organization.id, {
      status: "open",
      dueAfter: dayStart,
      dueBefore: dayEnd,
    });
    const upcoming = listTasks(organization.id, { status: "open", dueAfter: dayEnd });

    expect(overdue.map((row) => row.title)).toEqual(["Past"]);
    expect(dueToday.map((row) => row.title)).toEqual(["Now"]);
    expect(upcoming.map((row) => row.title)).toEqual(["Later"]);
  });
});
