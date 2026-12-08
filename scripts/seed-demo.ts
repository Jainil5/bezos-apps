import { getDb, resolveDbPath } from "../src/server/db/connection";
import { localAuthService } from "../src/server/services/auth";
import { setupOrganization } from "../src/server/services/organization";
import { createSharedCustomer } from "../src/server/services/customers";
import {
  convertQuotationToInvoice,
  createInvoice,
  createQuotation,
  issueInvoice,
  recordInvoicePayment,
  setQuotationStatus,
} from "../src/server/services/invoicer";
import {
  convertLeadToCustomer,
  createLeadRecord,
  createTaskRecord,
  logCrmActivity,
  moveDealToStage,
  startConversation,
} from "../src/server/services/crm";
import {
  createReviewRequest,
  generateReviewLink,
  submitReview,
  updateComplaintStatus,
} from "../src/server/services/reviews";
import { createBranch, createProduct } from "../src/server/repositories/shared";
import { createTaxRate } from "../src/server/repositories/invoicer";
import { listPipelineStages, listPipelines } from "../src/server/repositories/crm";
import { createAutomationRule } from "../src/server/repositories/crm-comms";
import { listFormQuestions, listReviewForms } from "../src/server/repositories/reviews";
import { addDays, todayDateString } from "../src/lib/date";

/**
 * Loads a clearly labelled sample dataset: "Brew Cafe (Sample Data)".
 * Everything created here is demo content — delete it with `npm run db:reset`.
 * Usage: npm run seed:demo
 */
const DEMO_EMAIL = "alex@brewcafe.example";
const DEMO_PASSWORD = "brewcafe-demo";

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

const today = todayDateString(organization.timezone);
const branch = createBranch(organization.id, {
  name: "Brew Cafe — Downtown (Sample)",
  address: "1 Sample Street, Demo City",
  phone: "+1 555 0100",
});

const tax = createTaxRate(organization.id, { name: "Sales tax (sample)", rateBps: 825, isDefault: true });

const pizza = createProduct(organization.id, {
  name: "Cheese Pizza",
  description: "Sample item — 12 inch cheese pizza",
  type: "product",
  sku: "SAMPLE-PIZZA",
  defaultPriceMinor: 1200,
  currency: organization.currency,
});
const pasta = createProduct(organization.id, {
  name: "White Sauce Pasta",
  description: "Sample item — penne in white sauce",
  type: "product",
  sku: "SAMPLE-PASTA",
  defaultPriceMinor: 950,
  currency: organization.currency,
});
const coffee = createProduct(organization.id, {
  name: "Cold Coffee",
  description: "Sample item — iced coffee",
  type: "product",
  sku: "SAMPLE-COFFEE",
  defaultPriceMinor: 400,
  currency: organization.currency,
});

const { customer: priya } = createSharedCustomer(
  organization.id,
  {
    name: "Priya Nair (Sample)",
    email: "priya@example.com",
    phone: "+1 555 0101",
    companyName: "Northside Office (Sample)",
    notes: "Sample customer created by the demo seed.",
  },
  { userId: user.id, sourceApp: "crm", allowDuplicates: true },
);

const { customer: marco } = createSharedCustomer(
  organization.id,
  {
    name: "Marco Silva (Sample)",
    email: "marco@example.com",
    phone: "+1 555 0102",
    notes: "Sample walk-in customer.",
  },
  { userId: user.id, sourceApp: "invoicer", allowDuplicates: true },
);

// Lead -> customer -> won deal.
const lead = createLeadRecord(
  organization.id,
  {
    name: "Priya Nair (Sample)",
    email: "priya@example.com",
    phone: "+1 555 0101",
    companyName: "Northside Office (Sample)",
    source: "walk_in",
    interest: "Office catering for 40 people",
    status: "qualified",
    ownerUserId: user.id,
    priority: "high",
    notes: "Sample lead that converts into the catering deal.",
  },
  { userId: user.id },
);

const pipeline = listPipelines(organization.id)[0];
const stages = listPipelineStages(pipeline.id);
const stageByName = (name: string) => stages.find((stage) => stage.name === name);
const wonStage = stages.find((stage) => stage.is_closed_won === 1);
if (!wonStage) throw new Error("Default pipeline has no won stage");

const conversion = convertLeadToCustomer(
  organization.id,
  lead.id,
  {
    createDeal: true,
    dealTitle: "Office catering — 40 people (Sample)",
    dealValueMinor: 48000,
    pipelineId: pipeline.id,
    stageId: stageByName("Qualified")?.id,
  },
  { userId: user.id },
);

if (!conversion.dealId) throw new Error("Lead conversion did not create a deal");
for (const stageName of ["Proposal sent", "Negotiation"]) {
  const stage = stageByName(stageName);
  if (stage) moveDealToStage(organization.id, conversion.dealId, stage.id, { userId: user.id });
}
moveDealToStage(organization.id, conversion.dealId, wonStage.id, {
  userId: user.id,
  outcomeReason: "Signed for the office lunch (sample).",
});

// Quotation -> invoice -> partial payment.
const quotation = createQuotation(
  organization.id,
  {
    customerId: priya.id,
    issueDate: today,
    expiryDate: addDays(today, 14),
    sourceDealId: conversion.dealId,
    notes: "Sample quotation created by the demo seed.",
    lines: [
      { productServiceId: pizza.id, description: pizza.name, quantityMilli: 20000, unitPriceMinor: 1200, taxRateId: tax.id },
      { productServiceId: pasta.id, description: pasta.name, quantityMilli: 20000, unitPriceMinor: 950, taxRateId: tax.id },
      { productServiceId: coffee.id, description: coffee.name, quantityMilli: 40000, unitPriceMinor: 400, taxRateId: tax.id },
    ],
  },
  { userId: user.id },
);
setQuotationStatus(organization.id, quotation.id, "sent", { userId: user.id });
setQuotationStatus(organization.id, quotation.id, "accepted", { userId: user.id });

const invoice = convertQuotationToInvoice(organization.id, quotation.id, {
  userId: user.id,
  issueDate: today,
  dueDate: addDays(today, 14),
});
issueInvoice(organization.id, invoice.id, { userId: user.id });
recordInvoicePayment(
  organization.id,
  invoice.id,
  {
    paymentDate: today,
    amountMinor: 20000,
    method: "bank_transfer",
    reference: "SAMPLE-DEP-1",
    notes: "Sample deposit.",
  },
  { userId: user.id },
);

// A second invoice that is already past its due date, to show overdue handling.
const overdueInvoice = createInvoice(
  organization.id,
  {
    customerId: marco.id,
    issueDate: addDays(today, -30),
    dueDate: addDays(today, -16),
    notes: "Sample invoice that is past due.",
    lines: [
      { productServiceId: pizza.id, description: pizza.name, quantityMilli: 2000, unitPriceMinor: 1200, taxRateId: tax.id },
      { productServiceId: coffee.id, description: coffee.name, quantityMilli: 2000, unitPriceMinor: 400, taxRateId: tax.id },
    ],
  },
  { userId: user.id },
);
issueInvoice(organization.id, overdueInvoice.id, { userId: user.id });

createTaskRecord(
  organization.id,
  {
    title: "Call Priya about the catering menu (Sample)",
    description: "Sample follow-up task.",
    taskType: "follow_up",
    dueAt: `${addDays(today, 2)}T09:00:00.000Z`,
    priority: "medium",
    customerId: priya.id,
    assignedUserId: user.id,
  },
  { userId: user.id },
);

logCrmActivity(
  organization.id,
  {
    customerId: priya.id,
    activityType: "call",
    subject: "Confirmed the catering date (Sample)",
    body: "Sample activity logged by the demo seed.",
  },
  { userId: user.id },
);

startConversation(
  organization.id,
  {
    customerId: priya.id,
    channel: "phone",
    subject: "Catering questions (Sample)",
    assignedUserId: user.id,
    firstMessage: {
      direction: "inbound",
      sender: priya.name,
      body: "Sample message: can we add two more cold coffees?",
    },
  },
  { userId: user.id },
);

// Automation rules: one local action and one that needs a backend.
createAutomationRule(organization.id, {
  name: "Follow up on every review (Sample)",
  triggerType: "review_received",
  actionType: "create_task",
  actionConfig: { title: "Thank the customer for the review (Sample)", dueInDays: 2 },
  isEnabled: true,
});
createAutomationRule(organization.id, {
  name: "Message the customer on WhatsApp (Sample — will be skipped)",
  triggerType: "review_received",
  actionType: "send_message",
  actionConfig: {},
  isEnabled: true,
});

// Review requests: one answered, one with a live link to try.
const form = listReviewForms(organization.id)[0];
const answeredRequest = createReviewRequest(
  organization.id,
  {
    customerId: priya.id,
    branchId: branch.id,
    formId: form?.id ?? null,
    source: "pos",
    sourceReference: "SAMPLE-ORDER-1001",
    channel: "link",
    consentReference: "SAMPLE-CONSENT-1",
    entities: [
      { productServiceId: pizza.id, entityType: "product_service" },
      { productServiceId: pasta.id, entityType: "product_service" },
      { productServiceId: coffee.id, entityType: "product_service" },
    ],
  },
  { userId: user.id },
);
const answeredLink = generateReviewLink(organization.id, answeredRequest.id, {
  expiresInDays: 30,
  baseUrl: "http://localhost:3000",
  userId: user.id,
});
const questions = form ? listFormQuestions(form.id) : [];
const submission = submitReview(answeredLink.token, {
  overallRating: 3,
  overallText: "Sample review: food was good, but service could improve.",
  entityReviews: [
    { entityId: pizza.id, entityType: "product_service", displayName: pizza.name, rating: 5, reviewText: "Sample: pizza was great." },
    { entityId: pasta.id, entityType: "product_service", displayName: pasta.name, rating: 2, reviewText: "Sample: pasta arrived cold." },
    { entityId: coffee.id, entityType: "product_service", displayName: coffee.name, rating: 4 },
  ],
  answers: questions.map((question) => ({
    questionId: question.question_id,
    answer: question.question_type === "yes_no" ? "yes" : "Sample answer.",
  })),
});
updateComplaintStatus(
  organization.id,
  submission.submissionId,
  { status: "open", priority: "high" },
  { userId: user.id },
);

const openRequest = createReviewRequest(
  organization.id,
  {
    customerId: marco.id,
    branchId: branch.id,
    formId: form?.id ?? null,
    source: "manual",
    sourceReference: "SAMPLE-ORDER-1002",
    channel: "link",
    entities: [
      { productServiceId: pizza.id, entityType: "product_service" },
      { displayName: "Counter service (Sample)", entityType: "staff" },
    ],
  },
  { userId: user.id },
);
const openLink = generateReviewLink(organization.id, openRequest.id, {
  expiresInDays: 30,
  baseUrl: "http://localhost:3000",
  userId: user.id,
});

console.log("Sample dataset loaded: Brew Cafe (Sample Data)");
console.log(`Database: ${resolveDbPath()}`);
console.log("");
console.log(`Sign in with  ${DEMO_EMAIL}  /  ${DEMO_PASSWORD}`);
console.log("");
console.log("Try the public review page (no sign-in needed):");
console.log(`  ${openLink.url}`);
console.log(`  expires ${openLink.expiresAt}`);
console.log("");
console.log("This link was already answered and no longer works:");
console.log(`  ${answeredLink.url}`);
console.log("");
console.log("All of this is sample data. Run `npm run db:reset -- --yes` to remove it.");
