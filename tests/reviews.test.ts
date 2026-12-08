import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, setTestDatabase, type Db } from "@/server/db/connection";
import { hashPassword } from "@/server/services/password";
import { setupOrganization } from "@/server/services/organization";
import { createSharedCustomer } from "@/server/services/customers";
import { createProduct, createUser } from "@/server/repositories/shared";
import {
  attachQuestionToForm,
  createQuestionOption,
  createReviewForm,
  createReviewQuestion,
  getReviewRequest,
  listAnswers,
  listEntityReviews,
  listFormQuestions,
  listReviewRequests,
  listSubmissions,
} from "@/server/repositories/reviews";
import {
  cancelReviewRequest,
  createReviewRequest,
  expireReviewRequest,
  generateReviewLink,
  getPublicReviewContext,
  markReviewLinkOpened,
  resolveReviewToken,
  submitReview,
} from "@/server/services/reviews";
import { addDays, todayDateString } from "@/lib/date";

let db: Db;

beforeEach(() => {
  db = createTestDatabase();
  setTestDatabase(db);
});

afterEach(() => {
  setTestDatabase(null);
  db.close();
});

function workspace(name = "Reviews Test Co") {
  const user = createUser({
    email: `owner${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: hashPassword("password123"),
    displayName: "Owner",
  });
  const organization = setupOrganization({
    userId: user.id,
    name,
    currency: "USD",
    timezone: "UTC",
  });
  const { customer } = createSharedCustomer(organization.id, {
    name: "Review Customer",
    email: "reviewer@example.com",
  });
  const pizza = createProduct(organization.id, {
    name: "Cheese Pizza",
    defaultPriceMinor: 1200,
    currency: "USD",
  });
  const pasta = createProduct(organization.id, {
    name: "White Sauce Pasta",
    defaultPriceMinor: 950,
    currency: "USD",
  });
  return { user, organization, customer, pizza, pasta };
}

function requestWithLink(
  organizationId: string,
  customerId: string,
  entityIds: string[],
  expiresInDays = 30,
) {
  const request = createReviewRequest(organizationId, {
    customerId,
    entities: entityIds.map((productServiceId) => ({
      productServiceId,
      entityType: "product_service",
    })),
  });
  const link = generateReviewLink(organizationId, request.id, { expiresInDays });
  return { request, token: link.token, url: link.url };
}

describe("review links", () => {
  it("stores only a hash of the token and resolves it once", () => {
    const { organization, customer, pizza } = workspace();
    const { request, token, url } = requestWithLink(organization.id, customer.id, [pizza.id]);

    expect(url).toBe(`/r/${token}`);
    expect(token.length).toBeGreaterThanOrEqual(32);

    const stored = getReviewRequest(organization.id, request.id);
    expect(stored?.token_hash).toBeTruthy();
    expect(stored?.token_hash).not.toBe(token);
    expect(stored?.token_hint).toBe(token.slice(-4));
    expect(stored?.status).toBe("link_created");

    const resolved = resolveReviewToken(token);
    expect(resolved.state).toBe("ok");
    expect(resolveReviewToken("short").state).toBe("not_found");
    expect(resolveReviewToken(`${token}-tampered`).state).toBe("not_found");
  });

  it("marks a link as opened only when it is opened", () => {
    const { organization, customer, pizza } = workspace();
    const { request, token } = requestWithLink(organization.id, customer.id, [pizza.id]);
    const resolved = resolveReviewToken(token);
    expect(resolved.state).toBe("ok");
    if (resolved.state !== "ok") throw new Error("expected a usable link");

    markReviewLinkOpened(resolved.request);
    expect(getReviewRequest(organization.id, request.id)?.status).toBe("opened");
    expect(getReviewRequest(organization.id, request.id)?.opened_at).toBeTruthy();
  });

  it("stops working when the request is cancelled or expired", () => {
    const { organization, customer, pizza } = workspace();
    const cancelled = requestWithLink(organization.id, customer.id, [pizza.id]);
    cancelReviewRequest(organization.id, cancelled.request.id);
    expect(resolveReviewToken(cancelled.token).state).toBe("revoked");

    const expired = requestWithLink(organization.id, customer.id, [pizza.id]);
    expireReviewRequest(organization.id, expired.request.id);
    expect(resolveReviewToken(expired.token).state).toBe("expired");
  });

  it("stops working after the expiry date passes", () => {
    const { organization, customer, pizza } = workspace();
    const { token } = requestWithLink(organization.id, customer.id, [pizza.id], 1);
    const yesterday = `${addDays(todayDateString(), -1)}T23:59:59.000Z`;
    db.prepare("UPDATE review_requests SET expires_at = ? WHERE token_hash IS NOT NULL").run(yesterday);

    expect(resolveReviewToken(token).state).toBe("expired");
  });
});

describe("submissions", () => {
  it("keeps the overall review separate from several entity reviews", () => {
    const { organization, customer, pizza, pasta } = workspace();
    const { request, token } = requestWithLink(organization.id, customer.id, [pizza.id, pasta.id]);

    const result = submitReview(token, {
      overallRating: 3,
      overallText: "Food was good, but service could improve.",
      entityReviews: [
        { entityId: pizza.id, entityType: "product_service", displayName: pizza.name, rating: 5 },
        {
          entityId: pasta.id,
          entityType: "product_service",
          displayName: pasta.name,
          rating: 2,
          reviewText: "Arrived cold.",
        },
      ],
    });

    const submission = listSubmissions(organization.id)[0];
    expect(submission.id).toBe(result.submissionId);
    expect(submission.overall_rating).toBe(3);
    expect(submission.overall_text).toBe("Food was good, but service could improve.");
    expect(submission.customer_id).toBe(customer.id);
    expect(submission.organization_id).toBe(organization.id);

    const entityReviews = listEntityReviews(submission.id);
    expect(entityReviews).toHaveLength(2);
    expect(entityReviews.map((row) => row.rating).sort()).toEqual([2, 5]);
    expect(entityReviews.every((row) => row.submission_id === submission.id)).toBe(true);

    expect(getReviewRequest(organization.id, request.id)?.status).toBe("submitted");
    expect(resolveReviewToken(token).state).toBe("already_submitted");
  });

  it("accepts exactly one submission per request", () => {
    const { organization, customer, pizza } = workspace();
    const { token } = requestWithLink(organization.id, customer.id, [pizza.id]);

    submitReview(token, { overallRating: 4, entityReviews: [] });
    expect(() => submitReview(token, { overallRating: 5, entityReviews: [] })).toThrow(
      /already submitted/,
    );
    expect(listSubmissions(organization.id)).toHaveLength(1);
  });

  it("validates the rating range and rejects unknown entities", () => {
    const { organization, customer, pizza } = workspace();
    const first = requestWithLink(organization.id, customer.id, [pizza.id]);
    expect(() => submitReview(first.token, { overallRating: 0, entityReviews: [] })).toThrow(
      /1 to 5/,
    );
    expect(() => submitReview(first.token, { overallRating: 6, entityReviews: [] })).toThrow(
      /1 to 5/,
    );
    expect(() => submitReview(first.token, { overallRating: 2.5, entityReviews: [] })).toThrow(
      /whole number/,
    );

    const second = requestWithLink(organization.id, customer.id, [pizza.id]);
    expect(() =>
      submitReview(second.token, {
        overallRating: 4,
        entityReviews: [
          { entityId: null, entityType: "other", displayName: "Not requested", rating: 4 },
        ],
      }),
    ).toThrow(/was not part of this request/);
  });

  it("requires required questions and allows optional ones to be skipped", () => {
    const { organization, customer, pizza } = workspace();
    const form = createReviewForm(organization.id, { name: "Test form", isDefault: true });
    const required = createReviewQuestion(organization.id, {
      questionText: "What could we improve?",
      questionType: "long_text",
    });
    const optional = createReviewQuestion(organization.id, {
      questionText: "May we contact you?",
      questionType: "yes_no",
    });
    attachQuestionToForm(form.id, required.id, { sortOrder: 0, isRequired: true });
    attachQuestionToForm(form.id, optional.id, { sortOrder: 1, isRequired: false });
    const choice = createReviewQuestion(organization.id, {
      questionText: "How did you hear about us?",
      questionType: "single_choice",
    });
    attachQuestionToForm(form.id, choice.id, { sortOrder: 2, isRequired: false });
    createQuestionOption(choice.id, { label: "A friend", value: "a_friend", sortOrder: 0 });

    const request = createReviewRequest(organization.id, {
      customerId: customer.id,
      formId: form.id,
      entities: [{ productServiceId: pizza.id, entityType: "product_service" }],
    });
    const link = generateReviewLink(organization.id, request.id, {});
    const questions = listFormQuestions(form.id);

    expect(() => submitReview(link.token, { overallRating: 4, entityReviews: [] })).toThrow(
      /Please answer: What could we improve\?/,
    );

    const result = submitReview(link.token, {
      overallRating: 4,
      entityReviews: [],
      answers: [{ questionId: required.id, answer: "Faster service" }],
    });
    const answers = listAnswers(result.submissionId);
    expect(answers).toHaveLength(1);
    expect(answers[0].question_id).toBe(required.id);
    expect(questions).toHaveLength(3);
  });

  it("exposes the public context without leaking other organization data", () => {
    const { organization, customer, pizza } = workspace("Public Context Co");
    const { request, token } = requestWithLink(organization.id, customer.id, [pizza.id]);
    const resolved = resolveReviewToken(token);
    if (resolved.state !== "ok") throw new Error("expected a usable link");

    const context = getPublicReviewContext(resolved.request);
    expect(context.organizationName).toContain("Public Context Co");
    expect(context.customerName).toBe(customer.name);
    expect(context.entities.map((entity) => entity.displayName)).toEqual([pizza.name]);
    expect(request.organization_id).toBe(organization.id);

    const other = workspace("Other Co");
    expect(listReviewRequests(other.organization.id)).toEqual([]);
    expect(listSubmissions(other.organization.id)).toEqual([]);
  });
});
