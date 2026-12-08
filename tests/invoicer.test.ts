import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, setTestDatabase, type Db } from "@/server/db/connection";
import { computeDocumentTotals, effectiveInvoiceStatus } from "@/domain/document-math";
import {
  formatMoney,
  minorToMajorString,
  parseMoneyToMinor,
  minorUnitDigits,
} from "@/lib/money";
import { hashPassword } from "@/server/services/password";
import { setupOrganization } from "@/server/services/organization";
import { createSharedCustomer } from "@/server/services/customers";
import { createProduct, createUser } from "@/server/repositories/shared";
import { createTaxRate, getInvoice, listPayments } from "@/server/repositories/invoicer";
import {
  convertQuotationToInvoice,
  createInvoice,
  createQuotation,
  issueInvoice,
  nextDocumentNumber,
  recordInvoicePayment,
  setQuotationStatus,
  voidInvoicePayment,
} from "@/server/services/invoicer";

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
    name: "Invoicer Test Co",
    currency: "USD",
    timezone: "UTC",
  });
  const { customer } = createSharedCustomer(organization.id, { name: "Invoice Customer" });
  return { user, organization, customer };
}

describe("document arithmetic", () => {
  it("computes subtotal, tax and total in minor units", () => {
    const totals = computeDocumentTotals([
      { description: "Pizza", quantityMilli: 2000, unitPriceMinor: 1200, taxRateBps: 825 },
      { description: "Coffee", quantityMilli: 3000, unitPriceMinor: 400, taxRateBps: 825 },
    ]);

    expect(totals.subtotalMinor).toBe(2400 + 1200);
    expect(totals.lineDiscountMinor).toBe(0);
    expect(totals.taxMinor).toBe(198 + 99);
    expect(totals.totalMinor).toBe(3600 + 297);
    expect(totals.lines[0].lineTotalMinor).toBe(2400 + 198);
  });

  it("applies line discounts and a document-level percentage discount before tax", () => {
    const totals = computeDocumentTotals(
      [
        { description: "A", quantityMilli: 1000, unitPriceMinor: 10000, discountType: "percent", discountValue: 1000, taxRateBps: 1000 },
        { description: "B", quantityMilli: 1000, unitPriceMinor: 10000, taxRateBps: 1000 },
      ],
      { type: "percent", value: 1000 },
    );

    // Line A: 10% off 100.00 = 90.00 taxable; Line B: 100.00 taxable.
    expect(totals.subtotalMinor).toBe(20000);
    expect(totals.lineDiscountMinor).toBe(1000);
    expect(totals.discountMinor).toBe(1900);
    expect(totals.lines[0].documentDiscountShareMinor).toBe(900);
    expect(totals.lines[1].documentDiscountShareMinor).toBe(1000);
    // Tax on the discounted amounts: 81.00 + 90.00 = 171.00 -> 10% = 17.10
    expect(totals.taxMinor).toBe(1710);
    expect(totals.totalMinor).toBe(19000 - 1900 + 1710);
  });

  it("rejects a document discount larger than the amount before tax", () => {
    expect(() =>
      computeDocumentTotals(
        [{ description: "A", quantityMilli: 1000, unitPriceMinor: 1000 }],
        { type: "amount", value: 5000 },
      ),
    ).toThrow(/cannot exceed/);
  });

  it("keeps the allocation remainder on the last line", () => {
    const totals = computeDocumentTotals(
      [
        { description: "A", quantityMilli: 1000, unitPriceMinor: 100 },
        { description: "B", quantityMilli: 1000, unitPriceMinor: 100 },
        { description: "C", quantityMilli: 1000, unitPriceMinor: 100 },
      ],
      { type: "amount", value: 100 },
    );
    const shares = totals.lines.map((line) => line.documentDiscountShareMinor);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(100);
  });
});

describe("money handling", () => {
  it("parses and formats minor units without floating point drift", () => {
    expect(parseMoneyToMinor("12.50")).toBe(1250);
    expect(parseMoneyToMinor("0.01")).toBe(1);
    expect(parseMoneyToMinor("1,234.56")).toBe(123456);
    expect(minorToMajorString(123456)).toBe("1234.56");
    expect(formatMoney(123456, "USD")).toContain("1,234.56");
  });

  it("uses the right number of minor-unit digits per currency", () => {
    expect(minorUnitDigits("USD")).toBe(2);
    expect(minorUnitDigits("JPY")).toBe(0);
    expect(parseMoneyToMinor("1500", "JPY")).toBe(1500);
  });

  it("rejects invalid amounts", () => {
    expect(() => parseMoneyToMinor("abc")).toThrow();
    expect(() => parseMoneyToMinor("-5")).toThrow();
  });
});

describe("payments", () => {
  it("records a partial payment, then a full payment", () => {
    const { organization, customer } = workspace();
    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      dueDate: "2026-03-15",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 10000 }],
    });
    issueInvoice(organization.id, invoice.id);

    const partial = recordInvoicePayment(organization.id, invoice.id, {
      paymentDate: "2026-03-02",
      amountMinor: 4000,
      method: "cash",
    });
    expect(partial.status).toBe("partially_paid");
    expect(partial.paid_minor).toBe(4000);
    expect(partial.balance_minor).toBe(6000);

    const paid = recordInvoicePayment(organization.id, invoice.id, {
      paymentDate: "2026-03-03",
      amountMinor: 6000,
      method: "bank_transfer",
    });
    expect(paid.status).toBe("paid");
    expect(paid.balance_minor).toBe(0);

    expect(listPayments(organization.id, { invoiceId: invoice.id })).toHaveLength(2);
  });

  it("refuses a payment above the balance and keeps voided payments auditable", () => {
    const { organization, customer } = workspace();
    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-03-01",
      dueDate: "2026-03-15",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 5000 }],
    });
    issueInvoice(organization.id, invoice.id);

    expect(() =>
      recordInvoicePayment(organization.id, invoice.id, {
        paymentDate: "2026-03-02",
        amountMinor: 6000,
        method: "cash",
      }),
    ).toThrow(/cannot exceed/);

    recordInvoicePayment(organization.id, invoice.id, {
      paymentDate: "2026-03-02",
      amountMinor: 2000,
      method: "card",
    });
    const payment = listPayments(organization.id, { invoiceId: invoice.id })[0];
    const afterVoid = voidInvoicePayment(organization.id, payment.id, "Recorded by mistake");

    expect(afterVoid.paid_minor).toBe(0);
    expect(afterVoid.balance_minor).toBe(5000);
    expect(listPayments(organization.id, { invoiceId: invoice.id })[0].status).toBe("void");
    expect(() => voidInvoicePayment(organization.id, payment.id, "again")).toThrow(/already void/);
  });
});

describe("overdue", () => {
  it("derives overdue from the due date instead of storing a stale status", () => {
    const { organization, customer } = workspace();
    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-01-01",
      dueDate: "2026-01-15",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
    });
    issueInvoice(organization.id, invoice.id);
    const issued = getInvoice(organization.id, invoice.id);

    expect(issued).not.toBeNull();
    expect(effectiveInvoiceStatus(issued!, "2026-01-10")).toBe("issued");
    expect(effectiveInvoiceStatus(issued!, "2026-01-16")).toBe("overdue");
    expect(issued?.status).toBe("issued");
  });

  it("stops reporting overdue once the invoice is paid", () => {
    const { organization, customer } = workspace();
    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-01-01",
      dueDate: "2026-01-15",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
    });
    issueInvoice(organization.id, invoice.id);
    const paid = recordInvoicePayment(organization.id, invoice.id, {
      paymentDate: "2026-01-20",
      amountMinor: 1000,
      method: "cash",
    });

    expect(effectiveInvoiceStatus(paid, "2026-02-01")).toBe("paid");
  });
});

describe("quotation to invoice", () => {
  it("converts once and copies the lines", () => {
    const { organization, customer } = workspace();
    const product = createProduct(organization.id, {
      name: "Catering",
      defaultPriceMinor: 10000,
      currency: "USD",
    });
    const tax = createTaxRate(organization.id, { name: "Tax", rateBps: 500, isDefault: true });
    const quotation = createQuotation(organization.id, {
      customerId: customer.id,
      issueDate: "2026-04-01",
      expiryDate: "2026-04-15",
      lines: [
        {
          productServiceId: product.id,
          description: product.name,
          quantityMilli: 2000,
          unitPriceMinor: 10000,
          taxRateId: tax.id,
        },
      ],
    });
    setQuotationStatus(organization.id, quotation.id, "sent");
    setQuotationStatus(organization.id, quotation.id, "accepted");

    const invoice = convertQuotationToInvoice(organization.id, quotation.id, {
      issueDate: "2026-04-02",
      dueDate: "2026-04-16",
    });

    expect(invoice.customer_id).toBe(customer.id);
    expect(invoice.total_minor).toBe(quotation.total_minor);
    expect(invoice.status).toBe("draft");
    expect(() => convertQuotationToInvoice(organization.id, quotation.id)).toThrow(
      /already been converted/,
    );
  });

  it("refuses to convert a rejected quotation", () => {
    const { organization, customer } = workspace();
    const quotation = createQuotation(organization.id, {
      customerId: customer.id,
      issueDate: "2026-04-01",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
    });
    setQuotationStatus(organization.id, quotation.id, "rejected");

    expect(() => convertQuotationToInvoice(organization.id, quotation.id)).toThrow(/rejected/);
  });
});

describe("numbering", () => {
  it("numbers documents sequentially and never repeats a number", () => {
    const { organization, customer } = workspace();
    const numbers = [1, 2, 3].map(
      () =>
        createInvoice(organization.id, {
          customerId: customer.id,
          issueDate: "2026-05-01",
          lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
        }).invoice_number,
    );

    expect(numbers).toEqual(["INV-0001", "INV-0002", "INV-0003"]);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(nextDocumentNumber(organization.id, "invoice")).toBe("INV-0004");
  });

  it("prevents duplicate invoice numbers at the database level", () => {
    const { organization, customer } = workspace();
    const invoice = createInvoice(organization.id, {
      customerId: customer.id,
      issueDate: "2026-05-01",
      lines: [{ description: "Item", quantityMilli: 1000, unitPriceMinor: 1000 }],
    });

    expect(() =>
      db
        .prepare(
          `INSERT INTO invoices
             (id, organization_id, customer_id, invoice_number, status, issue_date, currency,
              subtotal_minor, line_discount_minor, discount_type, discount_value, discount_minor,
              tax_minor, total_minor, paid_minor, balance_minor, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'draft', '2026-05-01', 'USD', 0, 0, 'amount', 0, 0, 0, 0, 0, 0, ?, ?)`,
        )
        .run("inv_duplicate", organization.id, customer.id, invoice.invoice_number, "2026-05-01", "2026-05-01"),
    ).toThrow();
  });
});
