import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, setTestDatabase, type Db } from "@/server/db/connection";
import { appliedMigrations, listMigrationFiles, runMigrations } from "@/server/db/migrate";
import { hashPassword, verifyPassword } from "@/server/services/password";
import { localAuthService } from "@/server/services/auth";
import { setupOrganization } from "@/server/services/organization";
import { createSharedCustomer, getCustomer360 } from "@/server/services/customers";
import { createProduct, createUser, getCustomer, listCustomers } from "@/server/repositories/shared";
import { createInvoice } from "@/server/services/invoicer";
import { createReviewRequest } from "@/server/services/reviews";

let db: Db;

beforeEach(() => {
  db = createTestDatabase();
  setTestDatabase(db);
});

afterEach(() => {
  setTestDatabase(null);
  db.close();
});

function makeWorkspace(name: string) {
  const user = createUser({
    email: `${name.toLowerCase().replace(/[^a-z]/g, "")}@example.com`,
    passwordHash: hashPassword("password123"),
    displayName: `${name} owner`,
  });
  const organization = setupOrganization({
    userId: user.id,
    name,
    currency: "USD",
    timezone: "UTC",
  });
  return { user, organization };
}

describe("migrations", () => {
  it("migrates an empty database to the latest schema", () => {
    const files = listMigrationFiles();
    expect(files.length).toBeGreaterThan(0);

    const fresh = createTestDatabase();
    try {
      expect(appliedMigrations(fresh)).toEqual(files.map((file) => file.version));
      // Re-running is a no-op.
      expect(runMigrations(fresh)).toEqual([]);
    } finally {
      fresh.close();
    }
  });
});

describe("password hashing and authentication", () => {
  it("hashes passwords with a salt and verifies them", () => {
    const first = hashPassword("correct horse battery");
    const second = hashPassword("correct horse battery");
    expect(first).not.toEqual(second);
    expect(first).not.toContain("correct horse battery");
    expect(verifyPassword("correct horse battery", first)).toBe(true);
    expect(verifyPassword("wrong password", first)).toBe(false);
  });

  it("rejects short passwords", () => {
    expect(() => hashPassword("short")).toThrow(/at least 8/);
  });

  it("registers only the first user, then signs in and resolves sessions", () => {
    expect(localAuthService.isFirstRun()).toBe(true);
    const user = localAuthService.registerFirstUser({
      email: "Owner@Example.com",
      password: "password123",
      displayName: "Owner",
    });
    expect(user.email).toBe("owner@example.com");
    expect(localAuthService.isFirstRun()).toBe(false);
    expect(() =>
      localAuthService.registerFirstUser({
        email: "second@example.com",
        password: "password123",
        displayName: "Second",
      }),
    ).toThrow(/already exists/);

    const session = localAuthService.signIn({ email: "owner@example.com", password: "password123" });
    expect(session.token.length).toBeGreaterThan(20);
    expect(localAuthService.resolveSession(session.token)?.user.id).toBe(user.id);
    expect(localAuthService.resolveSession("not-a-real-token")).toBeNull();

    localAuthService.signOut(session.token);
    expect(localAuthService.resolveSession(session.token)).toBeNull();
    expect(() =>
      localAuthService.signIn({ email: "owner@example.com", password: "wrong-password" }),
    ).toThrow();
  });
});

describe("organization scoping", () => {
  it("keeps records of one organization invisible to another", () => {
    const first = makeWorkspace("First Co");
    const second = makeWorkspace("Second Co");

    const { customer } = createSharedCustomer(first.organization.id, {
      name: "Scoped Customer",
      email: "scoped@example.com",
    });

    expect(listCustomers(first.organization.id).map((row) => row.id)).toContain(customer.id);
    expect(listCustomers(second.organization.id)).toEqual([]);
    expect(getCustomer(second.organization.id, customer.id)).toBeNull();
    expect(getCustomer(first.organization.id, customer.id)?.name).toBe("Scoped Customer");
  });
});

describe("foreign keys", () => {
  it("refuses rows that reference a record in another organization", () => {
    const first = makeWorkspace("First Co");
    const second = makeWorkspace("Second Co");
    const { customer } = createSharedCustomer(first.organization.id, { name: "FK Customer" });

    expect(() =>
      createInvoice(second.organization.id, {
        customerId: customer.id,
        issueDate: "2026-01-01",
        lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
      }),
    ).toThrow(/Select a customer/);

    expect(() =>
      createReviewRequest(second.organization.id, {
        customerId: customer.id,
        entities: [{ displayName: "Item", entityType: "other" }],
      }),
    ).toThrow(/Select a customer/);
  });

  it("enforces foreign keys at the database level", () => {
    const { organization } = makeWorkspace("First Co");
    expect(() =>
      db
        .prepare(
          `INSERT INTO customers (id, organization_id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run("cus_missing_org", "org_does_not_exist", "Orphan", "2026-01-01", "2026-01-01"),
    ).toThrow();
    expect(organization.id).toBeTruthy();
  });
});

describe("shared masters", () => {
  it("reuses one customer and one product across all three apps", () => {
    const { organization } = makeWorkspace("Shared Co");
    const { customer } = createSharedCustomer(organization.id, {
      name: "Shared Customer",
      email: "shared@example.com",
    });
    const product = createProduct(organization.id, {
      name: "Shared Product",
      defaultPriceMinor: 1500,
      currency: "USD",
    });

    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-02-01",
      lines: [
        {
          productServiceId: product.id,
          description: product.name,
          quantityMilli: 2000,
          unitPriceMinor: 1500,
        },
      ],
    });
    const request = createReviewRequest(organization.id, {
      customerId: customer.id,
      entities: [{ productServiceId: product.id, entityType: "product_service" }],
    });

    expect(invoice.customer_id).toBe(customer.id);
    expect(request.customer_id).toBe(customer.id);
    expect(listCustomers(organization.id)).toHaveLength(1);

    const view = getCustomer360(organization.id, customer.id);
    expect(view?.customer.id).toBe(customer.id);
    expect(view?.invoices.map((row) => row.id)).toContain(invoice.id);
  });
});
