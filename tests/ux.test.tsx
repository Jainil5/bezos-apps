import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ConfirmButton } from "@/components/confirm-button";
import { CopyField } from "@/components/copy-field";
import { ReviewForm } from "@/components/review-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, Feedback, Field, Stars, StatusBadge, statusTone } from "@/components/ui";
import { MIN_REVIEW_SAMPLE, averageRating } from "@/lib/review-stats";
import { checkbox, integer, messageOf, returnTo, text, values, withMessage } from "@/server/actions/common";
import SuiteError from "@/app/(suite)/error";
import SuiteLoading from "@/app/(suite)/loading";

const noopAction = async () => {};

function read(...segments: string[]): string {
  return readFileSync(path.join(process.cwd(), ...segments), "utf8");
}

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(<>{node}</>);
}

describe("UX: empty states", () => {
  it("explains what is missing and what to do next", () => {
    const html = render(
      <EmptyState title="No invoices yet" description="Create your first quotation to get started.">
        <a className="btn btn-primary" href="/invoicer/quotations/new">
          New quotation
        </a>
      </EmptyState>,
    );
    expect(html).toContain("No invoices yet");
    expect(html).toContain("Create your first quotation to get started.");
    expect(html).toContain('href="/invoicer/quotations/new"');
  });

  it("stays valid without a description or children", () => {
    const html = render(<EmptyState title="Nothing here" />);
    expect(html).toContain("<h3>Nothing here</h3>");
    expect(html).not.toContain("<p>");
  });

  it("every core list page offers an empty state instead of a blank table", () => {
    const pages: { page: string; shared?: string }[] = [
      { page: "src/app/(suite)/dashboard/page.tsx" },
      { page: "src/app/(suite)/invoicer/invoices/page.tsx" },
      { page: "src/app/(suite)/invoicer/quotations/page.tsx" },
      { page: "src/app/(suite)/invoicer/payments/page.tsx" },
      { page: "src/app/(suite)/invoicer/customers/page.tsx", shared: "src/components/customers-view.tsx" },
      { page: "src/app/(suite)/invoicer/products/page.tsx", shared: "src/components/products-view.tsx" },
      { page: "src/app/(suite)/crm/contacts/page.tsx", shared: "src/components/customers-view.tsx" },
      { page: "src/app/(suite)/crm/contacts/[id]/page.tsx" },
      { page: "src/app/(suite)/crm/companies/page.tsx" },
      { page: "src/app/(suite)/crm/companies/[id]/page.tsx" },
      { page: "src/app/(suite)/crm/leads/page.tsx" },
      { page: "src/app/(suite)/crm/deals/page.tsx" },
      { page: "src/app/(suite)/crm/tasks/page.tsx" },
      { page: "src/app/(suite)/crm/inbox/page.tsx" },
      { page: "src/app/(suite)/crm/campaigns/page.tsx" },
      { page: "src/app/(suite)/crm/campaigns/[id]/page.tsx" },
      { page: "src/app/(suite)/crm/automations/page.tsx" },
      { page: "src/app/(suite)/search/page.tsx" },
      { page: "src/app/(suite)/notifications/page.tsx" },
      { page: "src/app/(suite)/reviews/page.tsx" },
      { page: "src/app/(suite)/reviews/requests/page.tsx" },
      { page: "src/app/(suite)/reviews/inbox/page.tsx" },
      { page: "src/app/(suite)/reviews/forms/page.tsx" },
      { page: "src/app/(suite)/reviews/products/page.tsx" },
      { page: "src/app/(suite)/reviews/customers/page.tsx" },
      { page: "src/app/(suite)/reviews/analytics/page.tsx" },
      { page: "src/app/(suite)/reviews/insights/page.tsx" },
      { page: "src/app/(suite)/ca/page.tsx" },
      { page: "src/app/(suite)/ca/clients/page.tsx" },
      { page: "src/app/(suite)/ca/clients/[id]/page.tsx" },
      { page: "src/app/(suite)/ca/upload/page.tsx" },
      { page: "src/app/(suite)/ca/transactions/page.tsx" },
      { page: "src/app/(suite)/ca/review/page.tsx" },
      { page: "src/app/(suite)/ca/categories/page.tsx" },
      { page: "src/app/(suite)/ca/analyze/page.tsx" },
      { page: "src/app/(suite)/ca/ask/page.tsx" },
      { page: "src/app/(suite)/ca/reports/page.tsx" },
      { page: "src/app/(suite)/ca/settings/page.tsx" },
    ];
    for (const entry of pages) {
      const source = read(entry.page) + (entry.shared ? read(entry.shared) : "");
      expect(source, `${entry.page} should render an empty state`).toContain("EmptyState");
    }
  });

  it("shows 'Not enough data' rather than an average for a small sample", () => {
    expect(averageRating([{ rating: 5, count: 2 }])).toBeNull();
    expect(averageRating([{ rating: 5, count: MIN_REVIEW_SAMPLE }])).not.toBeNull();
    const source = read("src/app/(suite)/reviews/page.tsx");
    expect(source).toContain("Not enough data");
    expect(source).toContain("MIN_REVIEW_SAMPLE");
  });
});

describe("UX: loading and error states", () => {
  it("announces loading politely for assistive technology", () => {
    const html = render(<SuiteLoading />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Loading");
  });

  it("shows a recoverable error without leaking internals", () => {
    const html = render(
      <SuiteError error={new Error("Could not read the invoice.")} reset={() => {}} />,
    );
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Could not read the invoice.");
    expect(html).toContain('<button type="button"');
    expect(html).toContain("Try again");
    expect(html).not.toContain("at Object");
  });

  it("falls back to a generic message when the error carries none", () => {
    const html = render(<SuiteError error={new Error("")} reset={() => {}} />);
    expect(html).toContain("The page could not be loaded.");
  });
});

describe("UX: form validation", () => {
  it("marks the overall rating required and leaves optional questions optional", () => {
    const html = render(
      <ReviewForm
        token="tok"
        action={noopAction}
        customerName="Priya"
        entities={[]}
        questions={[
          {
            questionId: "q1",
            questionText: "Would you come back?",
            questionType: "yes_no",
            isRequired: true,
            options: [],
          },
          {
            questionId: "q2",
            questionText: "Anything else?",
            questionType: "long_text",
            isRequired: false,
            options: [],
          },
        ]}
      />,
    );
    expect(html).toContain('required="" name="overallRating"');
    expect(html).toContain("Would you come back? *");
    expect(html).toContain("Anything else? (optional)");
    expect(html).toContain('required="" name="answer_q1"');
    expect(html).not.toContain('required="" name="answer_q2"');
  });

  it("rejects non-numeric numbers instead of silently saving zero", () => {
    const form = new FormData();
    form.set("quantity", "abc");
    expect(() => integer(form, "quantity", 1)).toThrow(/"abc" is not a number/);
    form.set("quantity", "");
    expect(integer(form, "quantity", 1)).toBe(1);
    form.set("quantity", "12.9");
    expect(integer(form, "quantity")).toBe(12);
  });

  it("trims text, reads checkboxes and drops blank multi-select values", () => {
    const form = new FormData();
    form.set("name", "  Priya  ");
    form.set("agree", "on");
    form.append("ids", "a");
    form.append("ids", "   ");
    form.append("ids", "b");
    expect(text(form, "name")).toBe("Priya");
    expect(text(form, "missing")).toBe("");
    expect(checkbox(form, "agree")).toBe(true);
    expect(checkbox(form, "missing")).toBe(false);
    expect(values(form, "ids")).toEqual(["a", "b"]);
  });

  it("keeps redirects on this app after a form is submitted", () => {
    const form = new FormData();
    form.set("returnTo", "https://evil.example/steal");
    expect(returnTo(form, "/invoicer/invoices")).toBe("/invoicer/invoices");
    form.set("returnTo", "/reviews/requests?status=opened");
    expect(returnTo(form, "/reviews/requests")).toBe("/reviews/requests?status=opened");
  });

  it("returns the user to the form with the reason and keeps existing filters", () => {
    expect(withMessage("/crm/leads?status=new", "error", "Title is required")).toBe(
      "/crm/leads?status=new&error=Title+is+required",
    );
    expect(messageOf(new Error("Invoice number already exists"))).toBe("Invoice number already exists");
    expect(messageOf({ issues: [{ message: "Rate must be at most 100%" }] })).toBe(
      "Rate must be at most 100%",
    );
    expect(messageOf("nope")).toBe("Something went wrong. Please try again.");
  });

  it("renders error and success feedback in the right live regions", () => {
    expect(render(<Feedback error="Could not save" />)).toContain('role="alert"');
    expect(render(<Feedback notice="Saved" />)).toContain('role="status"');
    expect(render(<Feedback />)).toBe("");
  });
});

describe("UX: responsive review submission flow", () => {
  it("collects one overall review plus one review per item in a single form", () => {
    const html = render(
      <ReviewForm
        token="tok"
        action={noopAction}
        customerName="Priya"
        entities={[
          { entityId: "p1", entityType: "product_service", displayName: "Cheese Pizza" },
          { entityId: null, entityType: "custom", displayName: "Patio seating" },
        ]}
        questions={[]}
      />,
    );
    expect(html).toContain('name="token" value="tok"');
    expect(html).toContain('name="entity_id" value="p1"');
    expect(html).toContain('name="entity_name" value="Patio seating"');
    expect(html.match(/role="radiogroup"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Overall rating"');
    expect(html).toContain('aria-label="Rating for Cheese Pizza"');
    expect(html).toContain('aria-label="Rating for Patio seating"');
    expect(html.match(/type="submit"/g)).toHaveLength(1);
  });

  it("still works when a request has no items and no extra questions", () => {
    const html = render(
      <ReviewForm token="tok" action={noopAction} customerName="Marco" entities={[]} questions={[]} />,
    );
    expect(html).toContain("How was your overall experience?");
    expect(html).not.toContain("Rate each item");
    expect(html).not.toContain("A few more questions");
  });

  it("keeps the public review page narrow and readable on a phone", () => {
    const page = read("src/app/r/[token]/page.tsx");
    expect(page).toContain('<main className="public-review">');

    const css = read("src/app/globals.css");
    const publicReview = css.slice(css.indexOf(".public-review {"));
    expect(publicReview.slice(0, 200)).toContain("max-width: 640px");
    expect(css).toMatch(/@media \(max-width: \d+px\)/);
  });
});

describe("UX: keyboard accessibility", () => {
  it("uses native radio inputs so ratings work with Tab and arrow keys", () => {
    const html = render(
      <ReviewForm token="tok" action={noopAction} customerName="Priya" entities={[]} questions={[]} />,
    );
    expect(html.match(/type="radio"/g)).toHaveLength(5);
    expect(html).not.toContain('tabindex="-1"');
    expect(html).not.toMatch(/tabindex="[1-9]/);
  });

  it("labels every text control in the review form", () => {
    const html = render(
      <ReviewForm
        token="tok"
        action={noopAction}
        customerName="Priya"
        entities={[{ entityId: "p1", entityType: "product_service", displayName: "Cold Coffee" }]}
        questions={[
          {
            questionId: "q1",
            questionText: "What did you order?",
            questionType: "short_text",
            isRequired: false,
            options: [],
          },
        ]}
      />,
    );
    const ids = [...html.matchAll(/<(?:input|textarea)[^>]*\sid="([^"]+)"/g)].map((match) => match[1]);
    const labels = [...html.matchAll(/<label for="([^"]+)"/g)].map((match) => match[1]);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(labels).toContain(id);
  });

  it("uses real buttons for actions so they are focusable and Enter/Space activate them", () => {
    const submit = render(<SubmitButton>Save invoice</SubmitButton>);
    expect(submit).toContain('<button type="submit"');
    expect(submit).toContain('aria-busy="false"');

    const confirm = render(
      <ConfirmButton
        action={noopAction}
        fields={{ invoiceId: "inv_1" }}
        label="Void payment"
        confirmMessage="Void this payment?"
      />,
    );
    expect(confirm).toContain('<button type="submit"');
    expect(confirm).toContain('name="invoiceId" value="inv_1"');

    const copy = render(<CopyField value="http://localhost:3000/r/abc" />);
    expect(copy).toContain('<button type="button"');
    expect(copy).toContain('aria-label="Review link"');
    expect(copy).toContain('readOnly=""');
  });

  it("exposes ratings, status and form fields to assistive technology", () => {
    expect(render(<Stars rating={4} />)).toContain('aria-label="4 out of 5"');
    expect(render(<StatusBadge status="partially_paid" />)).toContain("partially paid");
    expect(statusTone("paid")).toBe("success");
    expect(statusTone("overdue")).toBe("danger");
    expect(render(<Badge tone="danger">Overdue</Badge>)).toContain("badge-danger");

    const field = render(
      <Field label="Invoice number" htmlFor="invoiceNumber" hint="Leave blank to use the next number.">
        <input id="invoiceNumber" name="invoiceNumber" className="input" />
      </Field>,
    );
    expect(field).toContain('<label for="invoiceNumber">Invoice number</label>');
    expect(field).toContain("Leave blank to use the next number.");
  });
});
