import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listCustomers, listProducts } from "@/server/repositories/shared";
import { getInvoiceSettings, listTaxRates } from "@/server/repositories/invoicer";
import { createInvoiceAction } from "@/server/actions/invoicer";
import { addDays, todayDateString } from "@/lib/date";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { DocumentEditor } from "@/components/document-editor";
import { Card, Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);
  const customers = listCustomers(organization.id, { limit: 500 });
  const products = listProducts(organization.id);
  const taxRates = listTaxRates(organization.id);
  const settings = getInvoiceSettings(organization.id);
  const today = todayDateString(organization.timezone);

  return (
    <div className="stack">
      <PageHeader title="New invoice" description="Saved as a draft. Nothing is issued until you choose to issue it.">
        <Link className="btn btn-secondary" href="/invoicer/invoices">
          Back to invoices
        </Link>
      </PageHeader>
      <Feedback notice={notice} error={error} />

      {customers.length === 0 ? (
        <Card title="Add a customer first">
          <p className="muted">
            Invoices need a shared customer.{" "}
            <Link href="/invoicer/customers">Add one on the customers page</Link>.
          </p>
        </Card>
      ) : (
        <Card title="Invoice details">
          <DocumentEditor
            action={createInvoiceAction}
            documentType="invoice"
            currency={organization.currency}
            customers={customers.map((customer) => ({ id: customer.id, name: customer.name }))}
            products={products.map((product) => ({
              id: product.id,
              name: product.name,
              default_price_minor: product.default_price_minor,
              type: product.type,
            }))}
            taxRates={taxRates}
            defaults={{
              customerId: query(params, "customerId") || undefined,
              issueDate: today,
              dueDate: addDays(today, settings?.default_due_days ?? 14),
              terms: settings?.default_terms ?? "",
              paymentInstructions: settings?.payment_instructions ?? "",
            }}
            hidden={{ returnTo: "/invoicer/invoices" }}
            submitLabel="Save draft invoice"
          />
        </Card>
      )}
    </div>
  );
}
