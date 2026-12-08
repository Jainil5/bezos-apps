import { getDb, transaction, type Db } from "@/server/db/connection";
import {
  addOrganizationMember,
  createOrganization,
  recordActivity,
  recordAuditEvent,
  updateOrganization,
  upsertBusinessProfile,
  type OrganizationRow,
} from "@/server/repositories/shared";
import { upsertSequence } from "@/server/repositories/invoicer";
import {
  createPipeline,
  createPipelineStage,
  listPipelines,
} from "@/server/repositories/crm";
import {
  attachQuestionToForm,
  createReviewForm,
  createReviewQuestion,
  listReviewForms,
} from "@/server/repositories/reviews";

export const DEFAULT_PIPELINE_STAGES = [
  { name: "New", winProbability: 10 },
  { name: "Contacted", winProbability: 25 },
  { name: "Qualified", winProbability: 50 },
  { name: "Proposal sent", winProbability: 70 },
  { name: "Negotiation", winProbability: 85 },
  { name: "Won", winProbability: 100, isClosedWon: true },
  { name: "Lost", winProbability: 0, isClosedLost: true },
];

/** Creates the records every app expects to find on a fresh organization. */
export function ensureOrganizationDefaults(
  organizationId: string,
  currency: string,
  db: Db = getDb(),
): void {
  upsertSequence(
    organizationId,
    "invoice",
    { prefix: "INV-", nextNumber: 1, padding: 4 },
    db,
  );
  upsertSequence(
    organizationId,
    "quotation",
    { prefix: "QUO-", nextNumber: 1, padding: 4 },
    db,
  );
  if (listPipelines(organizationId, db).length === 0) {
    const pipeline = createPipeline(organizationId, { name: "Sales pipeline", isDefault: true }, db);
    DEFAULT_PIPELINE_STAGES.forEach((stage, index) => {
      createPipelineStage(
        pipeline.id,
        {
          name: stage.name,
          position: index,
          winProbability: stage.winProbability,
          isClosedWon: stage.isClosedWon,
          isClosedLost: stage.isClosedLost,
        },
        db,
      );
    });
  }
  if (listReviewForms(organizationId, db).length === 0) {
    const form = createReviewForm(
      organizationId,
      {
        name: "Default feedback form",
        description: "Overall rating plus per-item ratings and comments.",
        isDefault: true,
      },
      db,
    );
    const questions = [
      { text: "What went well?", type: "long_text", required: false },
      { text: "What could we improve?", type: "long_text", required: false },
      { text: "May we contact you about this feedback?", type: "yes_no", required: false },
    ];
    questions.forEach((question, index) => {
      const created = createReviewQuestion(
        organizationId,
        { questionText: question.text, questionType: question.type },
        db,
      );
      attachQuestionToForm(
        form.id,
        created.id,
        { sortOrder: index, isRequired: question.required },
        db,
      );
    });
  }
  void currency;
}

export interface SetupOrganizationInput {
  userId: string;
  name: string;
  industry?: string | null;
  country?: string | null;
  currency: string;
  timezone: string;
  legalName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
}

export function setupOrganization(
  input: SetupOrganizationInput,
  db: Db = getDb(),
): OrganizationRow {
  if (!input.name.trim()) throw new Error("Business name is required");
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    throw new Error("Currency must be a 3-letter ISO code");
  }
  return transaction(() => {
    const organization = createOrganization(
      {
        name: input.name.trim(),
        industry: input.industry ?? null,
        country: input.country ?? null,
        currency: input.currency.toUpperCase(),
        timezone: input.timezone || "UTC",
      },
      db,
    );
    addOrganizationMember(
      { organizationId: organization.id, userId: input.userId, role: "owner" },
      db,
    );
    upsertBusinessProfile(
      organization.id,
      {
        legalName: input.legalName ?? input.name,
        displayName: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        address: input.address ?? null,
      },
      db,
    );
    ensureOrganizationDefaults(organization.id, organization.currency, db);
    recordActivity(
      {
        organizationId: organization.id,
        activityType: "organization_created",
        sourceApp: "suite",
        title: `Workspace "${organization.name}" created`,
        createdBy: input.userId,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId: organization.id,
        userId: input.userId,
        action: "organization.setup",
        entityType: "organization",
        entityId: organization.id,
      },
      db,
    );
    return organization;
  }, db);
}

export function updateOrganizationSettings(
  organizationId: string,
  userId: string,
  input: {
    name: string;
    industry?: string | null;
    country?: string | null;
    currency: string;
    timezone: string;
    legalName?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
  },
  db: Db = getDb(),
): void {
  if (!input.name.trim()) throw new Error("Business name is required");
  transaction(() => {
    updateOrganization(
      organizationId,
      {
        name: input.name.trim(),
        industry: input.industry ?? null,
        country: input.country ?? null,
        currency: input.currency.toUpperCase(),
        timezone: input.timezone || "UTC",
      },
      db,
    );
    upsertBusinessProfile(
      organizationId,
      {
        legalName: input.legalName ?? null,
        displayName: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        address: input.address ?? null,
      },
      db,
    );
    recordAuditEvent(
      {
        organizationId,
        userId,
        action: "organization.update",
        entityType: "organization",
        entityId: organizationId,
      },
      db,
    );
  }, db);
}
