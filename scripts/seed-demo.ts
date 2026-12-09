import { getDb, resolveDbPath, resolveFilesDir } from "../src/server/db/connection";
import { localAuthService } from "../src/server/services/auth";
import { setupOrganization } from "../src/server/services/organization";
import { createSharedCustomer } from "../src/server/services/customers";
import { createCompanyRecord } from "../src/server/services/companies";
import {
  addCampaignAudienceMember,
  addDealLineItem,
  addInternalConversationNote,
  addManualMessage,
  completeTask,
  convertLeadToCustomer,
  createCampaignDraft,
  createDealRecord,
  createLeadRecord,
  createTaskRecord,
  logCrmActivity,
  markCampaignManuallyCompleted,
  moveDealToStage,
  saveContactProfile,
  setConversationStatus,
  startConversation,
  tagConversation,
  updateLeadDetails,
} from "../src/server/services/crm";
import {
  changeInvoiceStatus,
  convertQuotationToInvoice,
  createInvoice,
  createQuotation,
  duplicateInvoice,
  issueInvoice,
  recordInvoicePayment,
  setQuotationStatus,
  voidInvoicePayment,
} from "../src/server/services/invoicer";
import {
  cancelReviewRequest,
  createReviewRequest,
  expireReviewRequest,
  generateReviewLink,
  submitReview,
  updateComplaintStatus,
} from "../src/server/services/reviews";
import { saveAttachment } from "../src/server/services/attachments";
import { createBranch, createProduct } from "../src/server/repositories/shared";
import { createTaxRate } from "../src/server/repositories/invoicer";
import {
  createAutomationRule,
  createMessageTemplate,
} from "../src/server/repositories/crm-comms";
import {
  createTag,
  listPipelineStages,
  listPipelines,
  setCustomerTag,
} from "../src/server/repositories/crm";
import { listFormQuestions, listReviewForms } from "../src/server/repositories/reviews";
import { addDays, todayDateString } from "../src/lib/date";

/**
 * Loads a clearly labelled sample dataset: "Brew Cafe (Sample Data)".
 *
 * Every record is synthetic demo content and is named so it is obvious on
 * screen. Nothing here fabricates a backend result: messaging and AI actions
 * stay recorded as skipped or unavailable, exactly as the running app would.
 *
 * Usage: npm run seed:demo        (requires an empty database)
 *        npm run db:reset -- --yes
 */
const DEMO_EMAIL = "alex@brewcafe.example";
const DEMO_PASSWORD = "brewcafe-demo";
const BASE_URL = process.env.BEZOS_DEMO_BASE_URL ?? "http://localhost:3000";

if (!localAuthService.isFirstRun()) {
  console.error("A local account already exists, so the sample dataset was not loaded.");
  console.error("Run `npm run db:reset -- --yes` first if you want a clean sample workspace.");
  process.exit(1);
}

getDb();

const user = localAuthService.registerFirstUser({
  email: DEMO_EMAIL,
  password: DEMO_PASSWORD,
  displayName: "Alex (Sample)",
});

const organization = setupOrganization({
  userId: user.id,
  name: "Brew Cafe (Sample Data)",
  industry: "Food and beverage",
  country: "United States",
  currency: "USD",
  timezone: "UTC",
  legalName: "Brew Cafe Sample LLC",
  email: "hello@brewcafe.example",
  phone: "+1 555 0100",
  address: "1 Sample Street, Demo City",
});

const org = organization.id;
const today = todayDateString(organization.timezone);
const as = (name: string) => `${name} (Sample)`;

/* ------------------------------- branches -------------------------------- */

const downtown = createBranch(org, {
  name: as("Brew Cafe — Downtown"),
  address: "1 Sample Street, Demo City",
  phone: "+1 555 0100",
});
const riverside = createBranch(org, {
  name: as("Brew Cafe — Riverside"),
  address: "44 River Walk, Demo City",
  phone: "+1 555 0199",
});

/* ------------------------------ tax and catalog -------------------------- */

const salesTax = createTaxRate(org, {
  name: as("Sales tax"),
  rateBps: 825,
  isDefault: true,
});
const serviceTax = createTaxRate(org, {
  name: as("Service tax"),
  rateBps: 500,
  isDefault: false,
});

const pizza = createProduct(org, {
  name: as("Cheese Pizza"),
  description: "Sample item — 12 inch cheese pizza",
  type: "product",
  sku: "SAMPLE-PIZZA",
  defaultPriceMinor: 1200,
  currency: organization.currency,
});
const pasta = createProduct(org, {
  name: as("White Sauce Pasta"),
  description: "Sample item — penne in white sauce",
  type: "product",
  sku: "SAMPLE-PASTA",
  defaultPriceMinor: 950,
  currency: organization.currency,
});
const coffee = createProduct(org, {
  name: as("Cold Coffee"),
  description: "Sample item — iced coffee",
  type: "product",
  sku: "SAMPLE-COFFEE",
  defaultPriceMinor: 400,
  currency: organization.currency,
});
const beans = createProduct(org, {
  name: as("Roasted Beans 1kg"),
  description: "Sample item — house roasted beans",
  type: "product",
  sku: "SAMPLE-BEANS",
  defaultPriceMinor: 1600,
  currency: organization.currency,
});
const catering = createProduct(org, {
  name: as("Catering Package"),
  description: "Sample service — per-head catering package",
  type: "service",
  sku: "SAMPLE-CATERING",
  defaultPriceMinor: 85000,
  currency: organization.currency,
});
const workshop = createProduct(org, {
  name: as("Barista Workshop"),
  description: "Sample service — two hour workshop",
  type: "service",
  sku: "SAMPLE-WORKSHOP",
  defaultPriceMinor: 4500,
  currency: organization.currency,
});

/* -------------------------------- companies ------------------------------ */

const northside = createCompanyRecord(
  org,
  {
    name: as("Northside Office"),
    website: "northside.example",
    industry: "Office administration",
    phone: "+1 555 0201",
    email: "office@northside.example",
    address: "210 North Street, Demo City",
    notes: "Sample account: weekly coffee and monthly catering.",
  },
  { userId: user.id },
);
const lumen = createCompanyRecord(
  org,
  {
    name: as("Lumen Boutique Hotel"),
    website: "lumen-hotel.example",
    industry: "Hospitality",
    phone: "+1 555 0202",
    email: "events@lumen.example",
    address: "9 Harbour Road, Demo City",
    notes: "Sample account: weekend brunch and event catering.",
  },
  { userId: user.id },
);
const roasters = createCompanyRecord(
  org,
  {
    name: as("City Roasters"),
    industry: "Coffee roasting",
    email: "hello@cityroasters.example",
    notes: "Sample account: roasted bean supply.",
  },
  { userId: user.id },
);

/* -------------------------------- customers ------------------------------ */

const { customer: priya } = createSharedCustomer(
  org,
  {
    name: as("Priya Nair"),
    email: "priya@example.com",
    phone: "+1 555 0101",
    companyId: northside.id,
    notes: "Sample customer — office catering.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);
const { customer: marco } = createSharedCustomer(
  org,
  {
    name: as("Marco Silva"),
    email: "marco@example.com",
    phone: "+1 555 0102",
    companyName: as("Walk-in"),
    notes: "Sample walk-in customer.",
  },
  { userId: user.id, sourceApp: "invoicer", allowDuplicates: true },
);
const { customer: dana } = createSharedCustomer(
  org,
  {
    name: as("Dana Whitfield"),
    email: "dana@example.com",
    phone: "+1 555 0103",
    companyId: roasters.id,
    notes: "Sample customer — buys beans and catering.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);
const { customer: elena } = createSharedCustomer(
  org,
  {
    name: as("Elena Fischer"),
    email: "elena@example.com",
    phone: "+1 555 0104",
    companyId: northside.id,
    notes: "Sample prospect from the website form.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);
const { customer: sam } = createSharedCustomer(
  org,
  {
    name: as("Sam Okafor"),
    email: "sam@example.com",
    phone: "+1 555 0105",
    notes: "Sample customer with an unpaid invoice.",
  },
  { userId: user.id, sourceApp: "invoicer", allowDuplicates: true },
);
const { customer: aisha } = createSharedCustomer(
  org,
  {
    name: as("Aisha Khan"),
    email: "aisha@example.com",
    phone: "+1 555 0106",
    companyId: lumen.id,
    notes: "Sample contact at the hotel events team.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);
const { customer: tom } = createSharedCustomer(
  org,
  {
    name: as("Tom Bianchi"),
    email: "tom@example.com",
    phone: "+1 555 0107",
    notes: "Sample customer — workshop enquiry, no booking.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);
const { customer: grace } = createSharedCustomer(
  org,
  {
    name: as("Grace Lin"),
    email: "grace@example.com",
    phone: "+1 555 0108",
    companyId: northside.id,
    notes: "Sample customer — regular coffee supply.",
  },
  { userId: user.id, sourceApp: "invoicer", allowDuplicates: true },
);

const profiles: Array<[string, { lifecycleStage: string; source: string; sourceDetail: string }]> = [
  [priya.id, { lifecycleStage: "customer", source: "referral", sourceDetail: "Referred by Northside office" }],
  [marco.id, { lifecycleStage: "customer", source: "walk_in", sourceDetail: "Saturday counter visit" }],
  [dana.id, { lifecycleStage: "customer", source: "event", sourceDetail: "Demo City food fair" }],
  [elena.id, { lifecycleStage: "lead", source: "website", sourceDetail: "Catering enquiry form" }],
  [sam.id, { lifecycleStage: "customer", source: "walk_in", sourceDetail: "Repeat lunch visitor" }],
  [aisha.id, { lifecycleStage: "prospect", source: "cold_outreach", sourceDetail: "Hotel events list" }],
  [tom.id, { lifecycleStage: "inactive", source: "website", sourceDetail: "Workshop page visit" }],
  [grace.id, { lifecycleStage: "customer", source: "referral", sourceDetail: "Referred by Priya" }],
];
for (const [customerId, profile] of profiles) {
  saveContactProfile(org, customerId, { ...profile, status: "active", ownerUserId: user.id }, { userId: user.id });
}
// One contact stays unowned so the owner filter has something to exclude.
saveContactProfile(org, aisha.id, { ownerUserId: null }, { userId: user.id });

/* ---------------------------------- tags --------------------------------- */

const tagVip = createTag(org, { name: as("VIP"), color: "#7c3aed" });
const tagCatering = createTag(org, { name: as("Catering"), color: "#0f766e" });
const tagPayment = createTag(org, { name: as("Payment follow-up"), color: "#b45309" });
const tagReviewed = createTag(org, { name: as("Reviewed"), color: "#2563eb" });

const tagLinks: Array<[string, string]> = [
  [priya.id, tagCatering.id],
  [priya.id, tagVip.id],
  [dana.id, tagVip.id],
  [dana.id, tagCatering.id],
  [sam.id, tagPayment.id],
  [grace.id, tagVip.id],
  [elena.id, tagCatering.id],
];
for (const [customerId, tagId] of tagLinks) {
  setCustomerTag(org, customerId, tagId, true);
}

/* ------------------------------- attachments ----------------------------- */

const filesRoot = resolveFilesDir();
function sampleFile(fileName: string, lines: string[]): Uint8Array {
  return new TextEncoder().encode([`${fileName} — synthetic demo file`, ...lines, ""].join("\n"));
}
saveAttachment(org, {
  entityType: "customer",
  entityId: priya.id,
  fileName: "catering-menu-notes.txt",
  mimeType: "text/plain",
  bytes: sampleFile("catering-menu-notes", [
    "Preferred menu: cheese pizza, white sauce pasta, cold coffee.",
    "Serves 40, buffet style, 12:30 delivery.",
  ]),
}, { userId: user.id });
saveAttachment(org, {
  entityType: "company",
  entityId: northside.id,
  fileName: "account-billing-details.txt",
  mimeType: "text/plain",
  bytes: sampleFile("account-billing-details", [
    "Billing to Northside Office, net 14.",
    "Purchase order required above $500.",
  ]),
}, { userId: user.id });

/* --------------------------------- leads --------------------------------- */

const priyaLead = createLeadRecord(
  org,
  {
    name: as("Priya Nair"),
    email: "priya@example.com",
    phone: "+1 555 0101",
    companyName: as("Northside Office"),
    companyId: northside.id,
    source: "walk_in",
    interest: "Office catering for 40 people",
    status: "qualified",
    ownerUserId: user.id,
    priority: "high",
    notes: "Sample lead that converts into the catering deal.",
  },
  { userId: user.id },
);
const elenaLead = createLeadRecord(
  org,
  {
    name: as("Elena Fischer"),
    email: "elena@example.com",
    phone: "+1 555 0104",
    companyId: northside.id,
    source: "website",
    interest: "Monthly coffee subscription for the office",
    status: "contacted",
    ownerUserId: user.id,
    priority: "medium",
    notes: "Sample open lead waiting on a quote.",
  },
  { userId: user.id },
);
const aishaLead = createLeadRecord(
  org,
  {
    name: as("Aisha Khan — Lumen Hotel"),
    email: "aisha@lumen.example",
    companyId: lumen.id,
    source: "event",
    interest: "Weekend brunch catering",
    status: "new",
    priority: "high",
    notes: "Sample lead collected at the hospitality fair.",
  },
  { userId: user.id },
);
const danaLead = createLeadRecord(
  org,
  {
    name: as("Dana Whitfield — City Roasters"),
    email: "dana@cityroasters.example",
    companyId: roasters.id,
    source: "referral",
    interest: "Roasted bean supply, 20kg per month",
    status: "qualified",
    ownerUserId: user.id,
    priority: "medium",
  },
  { userId: user.id },
);
const tomLead = createLeadRecord(
  org,
  {
    name: as("Tom Bianchi"),
    email: "tom@example.com",
    source: "website",
    interest: "Barista workshop for two people",
    status: "new",
    priority: "low",
  },
  { userId: user.id },
);
updateLeadDetails(
  org,
  tomLead.id,
  { notes: "Sample lead — budget not confirmed yet." },
  { userId: user.id },
);

/* --------------------------- pipeline and deals -------------------------- */

const pipeline = listPipelines(org)[0];
const stages = listPipelineStages(pipeline.id);
const stageByName = (name: string) => stages.find((stage) => stage.name === name);
const wonStage = stages.find((stage) => stage.is_closed_won === 1);
const lostStage = stages.find((stage) => stage.is_closed_lost === 1);
if (!wonStage || !lostStage) throw new Error("Default pipeline is missing its closed stages");

const conversion = convertLeadToCustomer(
  org,
  priyaLead.id,
  {
    createDeal: true,
    dealTitle: as("Office catering — 40 people"),
    dealValueMinor: 48000,
    pipelineId: pipeline.id,
    stageId: stageByName("Qualified")?.id,
  },
  { userId: user.id },
);
const cateringDealId = conversion.dealId;
if (!cateringDealId) throw new Error("Lead conversion did not create a deal");
for (const stageName of ["Proposal sent", "Negotiation"]) {
  const stage = stageByName(stageName);
  if (stage) moveDealToStage(org, cateringDealId, stage.id, { userId: user.id });
}
moveDealToStage(org, cateringDealId, wonStage.id, {
  userId: user.id,
  outcomeReason: "Signed for the office lunch (sample).",
});
saveAttachment(org, {
  entityType: "deal",
  entityId: cateringDealId,
  fileName: "deal-scope-notes.txt",
  mimeType: "text/plain",
  bytes: sampleFile("deal-scope-notes", [
    "Buffet for 40, two hot mains, coffee station.",
    "Venue access from 11:30, service until 14:00.",
  ]),
}, { userId: user.id });

const brunchDeal = createDealRecord(
  org,
  {
    pipelineId: pipeline.id,
    stageId: stageByName("Proposal sent")?.id,
    customerId: aisha.id,
    companyId: lumen.id,
    title: as("Lumen Hotel — weekend brunch"),
    valueMinor: 125000,
    expectedCloseDate: addDays(today, 12),
    ownerUserId: user.id,
    notes: "Sample opportunity — proposal sent, awaiting the F&B manager.",
  },
  { userId: user.id },
);
addDealLineItem(org, brunchDeal.id, {
  productServiceId: catering.id,
  description: catering.name,
  quantityMilli: 12000,
  unitPriceMinor: 8500,
});
addDealLineItem(org, brunchDeal.id, {
  description: as("Coffee station (sample line)"),
  quantityMilli: 1000,
  unitPriceMinor: 21000,
});

const supplyDeal = createDealRecord(
  org,
  {
    pipelineId: pipeline.id,
    stageId: stageByName("Negotiation")?.id,
    customerId: dana.id,
    companyId: roasters.id,
    title: as("City Roasters — bean supply"),
    valueMinor: 68000,
    expectedCloseDate: addDays(today, 25),
    ownerUserId: user.id,
    notes: "Sample opportunity — price per kilo under discussion.",
  },
  { userId: user.id },
);
addDealLineItem(org, supplyDeal.id, {
  productServiceId: beans.id,
  description: beans.name,
  quantityMilli: 20000,
  unitPriceMinor: 1600,
});

const serviceDeal = createDealRecord(
  org,
  {
    pipelineId: pipeline.id,
    customerId: sam.id,
    title: as("Espresso service plan"),
    valueMinor: 24000,
    expectedCloseDate: addDays(today, 5),
    ownerUserId: user.id,
    notes: "Sample opportunity — newly created, not yet qualified.",
  },
  { userId: user.id },
);

const workshopDeal = createDealRecord(
  org,
  {
    pipelineId: pipeline.id,
    customerId: tom.id,
    title: as("Barista workshop booking"),
    valueMinor: 9000,
    expectedCloseDate: addDays(today, -10),
    notes: "Sample opportunity — closed lost to keep the history realistic.",
  },
  { userId: user.id },
);
moveDealToStage(org, workshopDeal.id, stageByName("Qualified")!.id, { userId: user.id });
moveDealToStage(org, workshopDeal.id, lostStage.id, {
  userId: user.id,
  outcomeReason: "Sample outcome — dates did not work out.",
});

/* --------------------------------- tasks --------------------------------- */

createTaskRecord(
  org,
  {
    title: as("Chase Sam's overdue invoice"),
    description: "Sample task — past due, so it lands in the Overdue view.",
    taskType: "follow_up",
    dueAt: `${addDays(today, -3)}T09:00:00.000Z`,
    priority: "high",
    customerId: sam.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
createTaskRecord(
  org,
  {
    title: as("Send the catering menu to Elena"),
    description: "Sample task — due today.",
    taskType: "email",
    dueAt: `${today}T09:30:00.000Z`,
    priority: "medium",
    customerId: elena.id,
    companyId: northside.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
createTaskRecord(
  org,
  {
    title: as("Confirm the Riverside tasting date"),
    description: "Sample task — due today, later in the day.",
    taskType: "call",
    dueAt: `${today}T16:00:00.000Z`,
    priority: "low",
    customerId: aisha.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
createTaskRecord(
  org,
  {
    title: as("Call Priya about the catering menu"),
    description: "Sample follow-up task.",
    taskType: "follow_up",
    dueAt: `${addDays(today, 2)}T09:00:00.000Z`,
    priority: "medium",
    customerId: priya.id,
    dealId: cateringDealId,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
createTaskRecord(
  org,
  {
    title: as("Call back Dana about bean supply"),
    description: "Sample task linked to an open lead.",
    taskType: "call",
    dueAt: `${addDays(today, 4)}T11:00:00.000Z`,
    priority: "medium",
    leadId: danaLead.id,
    companyId: roasters.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
const doneTask = createTaskRecord(
  org,
  {
    title: as("Send the brunch proposal"),
    description: "Sample task already finished.",
    taskType: "email",
    dueAt: `${addDays(today, -6)}T10:00:00.000Z`,
    priority: "high",
    dealId: brunchDeal.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);
completeTask(org, doneTask.id, { outcome: "Proposal emailed to the hotel (sample)." }, { userId: user.id });

/* ------------------------------- activities ------------------------------ */

logCrmActivity(
  org,
  {
    customerId: priya.id,
    activityType: "call",
    subject: as("Confirmed the catering date"),
    body: "Sample activity logged by the demo seed.",
  },
  { userId: user.id },
);
logCrmActivity(
  org,
  {
    customerId: aisha.id,
    activityType: "meeting",
    subject: as("Site visit at the hotel"),
    body: "Sample meeting — buffet room holds 60 guests.",
  },
  { userId: user.id },
);
logCrmActivity(
  org,
  {
    customerId: dana.id,
    activityType: "note",
    subject: as("Price sensitivity noted"),
    body: "Sample note — wants $14.50 per kilo to move forward.",
  },
  { userId: user.id },
);

/* ------------------------------- conversations --------------------------- */

const priyaConversation = startConversation(
  org,
  {
    customerId: priya.id,
    channel: "phone",
    subject: as("Catering questions"),
    assignedUserId: user.id,
    firstMessage: {
      direction: "inbound",
      sender: priya.name,
      body: "Sample message: can we add two more cold coffees?",
    },
  },
  { userId: user.id },
);
addManualMessage(
  org,
  priyaConversation,
  { direction: "outbound", body: "Sample reply: yes, we will add two more at no extra charge.", sender: user.display_name },
  { userId: user.id },
);
addInternalConversationNote(org, priyaConversation, "Sample internal note: tell the kitchen about the extra coffees.", {
  userId: user.id,
});
tagConversation(org, priyaConversation, tagCatering.id, true, { userId: user.id });

const hotelConversation = startConversation(
  org,
  {
    customerId: aisha.id,
    channel: "email",
    subject: as("Brunch enquiry received by email"),
    firstMessage: {
      direction: "inbound",
      sender: as("Lumen events desk"),
      body: "Sample message: do you cater a weekend brunch for 60 guests?",
    },
  },
  { userId: user.id },
);
setConversationStatus(org, hotelConversation, "open");

const billingConversation = startConversation(
  org,
  {
    customerId: sam.id,
    channel: "phone",
    subject: as("Invoice question"),
    assignedUserId: user.id,
    firstMessage: {
      direction: "inbound",
      sender: sam.name,
      body: "Sample message: I never received the invoice for last month.",
    },
  },
  { userId: user.id },
);
addManualMessage(
  org,
  billingConversation,
  { direction: "outbound", body: "Sample reply: re-sent today, the due date has moved to month end.", sender: user.display_name },
  { userId: user.id },
);
tagConversation(org, billingConversation, tagPayment.id, true, { userId: user.id });

/* -------------------------- templates and campaigns ---------------------- */

const thankYouTemplate = createMessageTemplate(org, {
  name: as("Review thank-you"),
  channel: "email",
  subject: "Thank you for reviewing {{ company }}",
  body: "Hi {{ name }},\n\nThanks for taking the time to review us. If anything was not right, reply to this message and we will make it good.\n\n— {{ company }}",
});
const cateringTemplate = createMessageTemplate(org, {
  name: as("Catering follow-up"),
  channel: "email",
  subject: "Catering for {{ company }}",
  body: "Hello {{ name }},\n\nFollowing up on your catering enquiry. Here is a sample menu for {{ company }}.\n\n— Alex",
});

const thankYouCampaign = createCampaignDraft(
  org,
  {
    name: as("Review thank-you — December"),
    channel: "email",
    templateId: thankYouTemplate.id,
    customerIds: [priya.id, dana.id, grace.id],
    notes: "Sample draft. Nothing has been sent — the audience is a local list only.",
  },
  { userId: user.id },
);
addCampaignAudienceMember(org, thankYouCampaign, marco.id, { userId: user.id });

const cateringCampaign = createCampaignDraft(
  org,
  {
    name: as("Catering outreach — hotels"),
    channel: "email",
    templateId: cateringTemplate.id,
    customerIds: [aisha.id, elena.id],
    notes: "Sample campaign marked complete by hand after the emails were sent elsewhere.",
  },
  { userId: user.id },
);
markCampaignManuallyCompleted(org, cateringCampaign);

/* -------------------------- automation rules (local) --------------------- */

createAutomationRule(org, {
  name: as("Tag the customer after a review"),
  triggerType: "review_received",
  actionType: "add_tag",
  actionConfig: { tagName: tagReviewed.name },
  isEnabled: true,
});
createAutomationRule(org, {
  name: as("Message the customer on WhatsApp"),
  triggerType: "review_received",
  actionType: "send_message",
  actionConfig: {},
  isEnabled: true,
});
createAutomationRule(org, {
  name: as("Open a call-back task after a complaint"),
  triggerType: "complaint_flagged",
  actionType: "create_task",
  actionConfig: { title: as("Call the customer about the complaint"), dueInDays: 1, priority: "high" },
  isEnabled: true,
});
createAutomationRule(org, {
  name: as("Notify the finance webhook"),
  triggerType: "deal_stage_changed",
  actionType: "call_webhook",
  actionConfig: {},
  isEnabled: false,
});

/* ---------------------- quotations and invoice history ------------------- */

const acceptedQuotation = createQuotation(
  org,
  {
    customerId: priya.id,
    issueDate: today,
    expiryDate: addDays(today, 14),
    sourceDealId: cateringDealId,
    notes: "Sample quotation created from the won catering deal.",
    lines: [
      { productServiceId: pizza.id, description: pizza.name, quantityMilli: 20000, unitPriceMinor: 1200, taxRateId: salesTax.id },
      { productServiceId: pasta.id, description: pasta.name, quantityMilli: 20000, unitPriceMinor: 950, taxRateId: salesTax.id },
      { productServiceId: coffee.id, description: coffee.name, quantityMilli: 40000, unitPriceMinor: 400, taxRateId: salesTax.id },
    ],
  },
  { userId: user.id },
);
setQuotationStatus(org, acceptedQuotation.id, "sent", { userId: user.id });
setQuotationStatus(org, acceptedQuotation.id, "accepted", { userId: user.id });

createQuotation(
  org,
  {
    customerId: aisha.id,
    issueDate: today,
    expiryDate: addDays(today, 21),
    sourceDealId: brunchDeal.id,
    notes: "Sample draft quotation — waiting for the hotel to confirm guest count.",
    discountType: "percent",
    discountValue: 500,
    lines: [
      { productServiceId: catering.id, description: catering.name, quantityMilli: 60000, unitPriceMinor: 8500, taxRateId: serviceTax.id },
      { productServiceId: coffee.id, description: coffee.name, quantityMilli: 60000, unitPriceMinor: 350, taxRateId: salesTax.id },
    ],
  },
  { userId: user.id },
);
const declinedQuotation = createQuotation(
  org,
  {
    customerId: tom.id,
    issueDate: addDays(today, -20),
    expiryDate: addDays(today, -6),
    sourceDealId: workshopDeal.id,
    notes: "Sample quotation the customer declined.",
    lines: [
      { productServiceId: workshop.id, description: workshop.name, quantityMilli: 2000, unitPriceMinor: 4500, taxRateId: serviceTax.id },
    ],
  },
  { userId: user.id },
);
setQuotationStatus(org, declinedQuotation.id, "sent", { userId: user.id });
setQuotationStatus(org, declinedQuotation.id, "rejected", { userId: user.id });

const invoicedFromDeal = convertQuotationToInvoice(org, acceptedQuotation.id, {
  userId: user.id,
  issueDate: today,
  dueDate: addDays(today, 14),
});
issueInvoice(org, invoicedFromDeal.id, { userId: user.id });
recordInvoicePayment(
  org,
  invoicedFromDeal.id,
  {
    paymentDate: today,
    amountMinor: 20000,
    method: "bank_transfer",
    reference: "SAMPLE-DEP-1",
    notes: "Sample deposit.",
  },
  { userId: user.id },
);

const cateringInvoice = createInvoice(
  org,
  {
    customerId: marco.id,
    issueDate: addDays(today, -30),
    dueDate: addDays(today, -16),
    notes: "Sample invoice that is past due.",
    lines: [
      { productServiceId: pizza.id, description: pizza.name, quantityMilli: 2000, unitPriceMinor: 1200, taxRateId: salesTax.id },
      { productServiceId: coffee.id, description: coffee.name, quantityMilli: 2000, unitPriceMinor: 400, taxRateId: salesTax.id },
    ],
  },
  { userId: user.id },
);
issueInvoice(org, cateringInvoice.id, { userId: user.id });

/**
 * Historical invoices spread over the last few months so the reports charts,
 * tax summary and revenue-by-customer views show a trend instead of one bar.
 * Payment amounts are a share of the calculated total, never a guessed number.
 */
const history: Array<{
  customer: string;
  issue: number;
  due: number;
  lines: Array<[typeof pizza, number, number]>;
  paidShare?: number;
  method?: "cash" | "bank_transfer" | "card" | "other";
  status?: "cancelled";
  discount?: number;
}> = [
  {
    customer: dana.id,
    issue: -96,
    due: -82,
    lines: [[beans, 30000, 1600]],
    paidShare: 1,
    method: "bank_transfer",
  },
  {
    customer: priya.id,
    issue: -74,
    due: -60,
    lines: [[pizza, 10000, 1200], [pasta, 8000, 950]],
    paidShare: 1,
    method: "card",
  },
  {
    customer: grace.id,
    issue: -58,
    due: -44,
    lines: [[coffee, 40000, 400]],
    discount: 800,
    paidShare: 1,
    method: "cash",
  },
  {
    customer: elena.id,
    issue: -41,
    due: -27,
    lines: [[catering, 1000, 8500]],
  },
  {
    customer: marco.id,
    issue: -25,
    due: -11,
    lines: [[beans, 12000, 1600], [pizza, 4000, 1200]],
    paidShare: 0.4,
    method: "bank_transfer",
  },
  {
    customer: sam.id,
    issue: -18,
    due: -4,
    lines: [[coffee, 25000, 400], [pasta, 3000, 950]],
  },
  {
    customer: tom.id,
    issue: -12,
    due: 2,
    lines: [[workshop, 1000, 4500]],
    status: "cancelled",
  },
];

for (const entry of history) {
  const invoice = createInvoice(
    org,
    {
      customerId: entry.customer,
      issueDate: addDays(today, entry.issue),
      dueDate: addDays(today, entry.due),
      discountType: "amount",
      discountValue: entry.discount ?? 0,
      notes: as("Historical sample invoice"),
      lines: entry.lines.map(([product, quantityMilli, unitPriceMinor]) => ({
        productServiceId: product.id,
        description: product.name,
        quantityMilli,
        unitPriceMinor,
        taxRateId: product.type === "service" ? serviceTax.id : salesTax.id,
      })),
    },
    { userId: user.id },
  );
  issueInvoice(org, invoice.id, { userId: user.id });
  if (entry.status === "cancelled") {
    changeInvoiceStatus(org, invoice.id, "cancelled", {
      userId: user.id,
      note: "Sample cancellation — the customer did not attend.",
    });
    continue;
  }
  if (entry.paidShare) {
    const amountMinor = Math.round(invoice.total_minor * entry.paidShare);
    const paid = recordInvoicePayment(
      org,
      invoice.id,
      {
        paymentDate: addDays(today, entry.issue + 12),
        amountMinor,
        method: entry.method ?? "other",
        reference: `SAMPLE-PAY-${Math.abs(entry.issue)}`,
        notes: as("Payment recorded in the demo seed"),
      },
      { userId: user.id },
    );
    // One payment is voided rather than deleted, to show the audit trail.
    if (entry.customer === grace.id) {
      const paymentRow = getDb()
        .prepare("SELECT id FROM invoice_payments WHERE invoice_id = ? LIMIT 1")
        .get(paid.id) as { id: string } | undefined;
      if (paymentRow) {
        voidInvoicePayment(org, paymentRow.id, "Sample correction — the cash entry was logged twice.", {
          userId: user.id,
        });
      }
    }
  }
}

const draftInvoice = createInvoice(
  org,
  {
    customerId: aisha.id,
    issueDate: today,
    dueDate: addDays(today, 21),
    notes: as("Draft invoice — not issued yet, so it is excluded from revenue"),
    lines: [
      { productServiceId: catering.id, description: catering.name, quantityMilli: 4000, unitPriceMinor: 8500, taxRateId: serviceTax.id },
    ],
  },
  { userId: user.id },
);
duplicateInvoice(org, draftInvoice.id, { userId: user.id });

/* ----------------------------- reviews and links ------------------------- */

const form = listReviewForms(org)[0];
const questions = form ? listFormQuestions(form.id) : [];
const answers = () =>
  questions.map((question) => ({
    questionId: question.question_id,
    answer: question.question_type === "yes_no" ? "yes" : as("Answer given through the demo seed"),
  }));

const reviewPlan: Array<{
  customer: string;
  branch: string;
  items: Array<typeof pizza>;
  overall: number;
  text: string;
  entityRatings: number[];
  complaint?: { status: "open" | "in_progress" | "resolved"; priority: string };
}> = [
  {
    customer: priya.id,
    branch: downtown.id,
    items: [pizza, pasta, coffee],
    overall: 3,
    text: "Sample review: food was good, but service could improve.",
    entityRatings: [5, 2, 4],
    complaint: { status: "open", priority: "high" },
  },
  {
    customer: priya.id,
    branch: downtown.id,
    items: [pizza, coffee],
    overall: 5,
    text: "Sample review: the pizza again, it is a house favourite.",
    entityRatings: [5, 5],
  },
  {
    customer: priya.id,
    branch: riverside.id,
    items: [pasta, beans],
    overall: 4,
    text: "Sample review: pasta was lovely at the Riverside counter.",
    entityRatings: [4, 5],
  },
  {
    customer: marco.id,
    branch: downtown.id,
    items: [pizza, pasta, coffee, beans],
    overall: 2,
    text: "Sample review: the pasta arrived cold and nobody apologised.",
    entityRatings: [4, 1, 3, 4],
    complaint: { status: "in_progress", priority: "medium" },
  },
  {
    customer: marco.id,
    branch: downtown.id,
    items: [pizza, coffee],
    overall: 4,
    text: "Sample review: quick service at lunch.",
    entityRatings: [4, 5],
  },
  {
    customer: marco.id,
    branch: riverside.id,
    items: [pizza, pasta],
    overall: 3,
    text: "Sample review: good food, cramped seating.",
    entityRatings: [4, 3],
  },
  {
    customer: dana.id,
    branch: downtown.id,
    items: [catering, pizza, pasta, coffee],
    overall: 5,
    text: "Sample review: the catering package ran smoothly for our team.",
    entityRatings: [5, 5, 4, 5],
  },
  {
    customer: dana.id,
    branch: riverside.id,
    items: [pizza, coffee, beans],
    overall: 4,
    text: "Sample review: beans are consistent, coffee a little weak.",
    entityRatings: [5, 3, 4],
  },
  {
    customer: dana.id,
    branch: downtown.id,
    items: [pizza, pasta, coffee],
    overall: 1,
    text: "Sample review: order was wrong and the refund took two weeks.",
    entityRatings: [2, 1, 1],
    complaint: { status: "resolved", priority: "critical" },
  },
  {
    customer: grace.id,
    branch: downtown.id,
    items: [pizza, coffee],
    overall: 5,
    text: "Sample review: weekly order, always reliable.",
    entityRatings: [5, 5],
  },
  {
    customer: elena.id,
    branch: riverside.id,
    items: [pasta, beans],
    overall: 4,
    text: "Sample review: pasta portion could be bigger.",
    entityRatings: [4, 4],
  },
];

let answered = 0;
for (const entry of reviewPlan) {
  const request = createReviewRequest(
    org,
    {
      customerId: entry.customer,
      branchId: entry.branch,
      formId: form?.id ?? null,
      source: answered === 0 ? "pos" : "manual",
      sourceReference: `SAMPLE-ORDER-${1000 + answered}`,
      channel: "link",
      consentReference: `SAMPLE-CONSENT-${1000 + answered}`,
      entities: entry.items.map((item) => ({
        productServiceId: item.id,
        entityType: "product_service",
      })),
    },
    { userId: user.id },
  );
  const link = generateReviewLink(org, request.id, {
    expiresInDays: 30,
    baseUrl: BASE_URL,
    userId: user.id,
  });
  submitReview(link.token, {
    overallRating: entry.overall,
    overallText: entry.text,
    entityReviews: entry.items.map((item, index) => ({
      entityId: item.id,
      entityType: "product_service",
      displayName: item.name,
      rating: entry.entityRatings[index],
      reviewText: index === 0 ? as(`Comment about ${item.name}`) : undefined,
    })),
    answers: answers(),
  });
  if (entry.complaint) {
    const submission = getDb()
      .prepare("SELECT id FROM review_submissions WHERE request_id = ?")
      .get(request.id) as { id: string };
    updateComplaintStatus(
      org,
      submission.id,
      { status: entry.complaint.status, priority: entry.complaint.priority },
      { userId: user.id },
    );
  }
  answered += 1;
}

// A live link to try during the pitch — open it, submit, and watch the inbox update.
const liveTargets: Array<[string, string, Array<typeof pizza>]> = [
  [sam.id, downtown.id, [pizza, pasta]],
  [aisha.id, riverside.id, [workshop, pizza]],
  [grace.id, downtown.id, [coffee, beans]],
];
const liveLinks: Array<{ url: string; expiresAt: string }> = [];
for (const [customerId, branchId, items] of liveTargets) {
  const request = createReviewRequest(
    org,
    {
      customerId,
      branchId,
      formId: form?.id ?? null,
      source: "manual",
      channel: "link",
      entities: items.map((item) => ({
        productServiceId: item.id,
        entityType: "product_service",
      })),
    },
    { userId: user.id },
  );
  const link = generateReviewLink(org, request.id, {
    expiresInDays: 30,
    baseUrl: BASE_URL,
    userId: user.id,
  });
  liveLinks.push({ url: link.url, expiresAt: link.expiresAt });
}

// Statuses that cannot be reached any other way: one expired and one cancelled.
const expiredRequest = createReviewRequest(
  org,
  {
    customerId: tom.id,
    branchId: downtown.id,
    formId: form?.id ?? null,
    channel: "link",
    entities: [{ productServiceId: pizza.id, entityType: "product_service" }],
  },
  { userId: user.id },
);
generateReviewLink(org, expiredRequest.id, { expiresInDays: 1, baseUrl: BASE_URL, userId: user.id });
expireReviewRequest(org, expiredRequest.id);

const cancelledRequest = createReviewRequest(
  org,
  {
    customerId: elena.id,
    branchId: riverside.id,
    formId: form?.id ?? null,
    channel: "link",
    entities: [{ productServiceId: coffee.id, entityType: "product_service" }],
  },
  { userId: user.id },
);
generateReviewLink(org, cancelledRequest.id, { expiresInDays: 7, baseUrl: BASE_URL, userId: user.id });
cancelReviewRequest(org, cancelledRequest.id, { userId: user.id });

// Still a draft: no link generated yet, and one custom item that is not a product.
createReviewRequest(
  org,
  {
    customerId: dana.id,
    branchId: downtown.id,
    formId: form?.id ?? null,
    channel: "email",
    entities: [
      { productServiceId: catering.id, entityType: "product_service" },
      { displayName: as("Weekend shift team"), entityType: "staff" },
    ],
  },
  { userId: user.id },
);

/* -------------------------------- reporting ------------------------------ */

const counts: Array<[string, string]> = [
  ["Customers", "customers"],
  ["Companies", "companies"],
  ["Leads", "leads"],
  ["Deals", "deals"],
  ["Tasks", "tasks"],
  ["Conversations", "conversations"],
  ["Campaigns", "campaigns"],
  ["Templates", "message_templates"],
  ["Quotations", "quotations"],
  ["Invoices", "invoices"],
  ["Payments", "invoice_payments"],
  ["Review requests", "review_requests"],
  ["Review submissions", "review_submissions"],
  ["Entity reviews", "entity_reviews"],
  ["Activities", "activities"],
  ["Audit events", "audit_events"],
  ["Automation runs", "automation_runs"],
  ["Tags", "contact_tags"],
];

const db = getDb();
console.log("Sample dataset loaded: Brew Cafe (Sample Data)");
console.log(`Database: ${resolveDbPath()}`);
console.log(`Local files: ${filesRoot}`);
console.log("");
console.log(`Sign in with  ${DEMO_EMAIL}  /  ${DEMO_PASSWORD}`);
console.log("");
console.log("Records created:");
for (const [label, table] of counts) {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number };
  console.log(`  ${label.padEnd(20)} ${row.c}`);
}
console.log("");
console.log("Try these live review links (no sign-in needed):");
for (const link of liveLinks) {
  console.log(`  ${link.url}   expires ${link.expiresAt}`);
}
console.log("");
console.log("The first answered link no longer works, which is how a submitted link behaves.");
console.log("All of this is sample data. Run `npm run db:reset -- --yes` to remove it.");
