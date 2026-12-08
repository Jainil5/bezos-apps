import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { listCustomers, listProducts } from "@/server/repositories/shared";
import { getInvoiceSettings, listTaxRates } from "@/server/repositories/invoicer";
import { createQuotationAction } from "@/server/actions/invoicer";
import { addDays, todayDateString } from "@/lib/date";
import { feedback, type SearchParams } from "@/lib/feedback";
import { DocumentEditor } from "@/components/document-editor";
import { Card, Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function NewQuotationPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const customers = listCustomers(organization.id, { limit: 500 });
  const products = listProducts(organization.id);
  const taxRates = listTaxRates(organization.id);
  const settings = getInvoiceSettings(organization.id);
  const today = todayDateString(organization.timezone);

  return (
    <div className="stack">
      <PageHeader title="New quotation" description="Drafts can be edited until they are converted.">
        <Link className="btn btn-secondary" href="/invoicer/quotations">
          Back to quotations
        </Link>
      </PageHeader>
      <Feedback notice={notice} error={error} />

      {customers.length === 0 ? (
        <Card title="Add a customer first">
          <p className="muted">
            Quotations need a shared customer.{" "}
            <Link href="/invoicer/customers">Add one on the customers page</Link>.
          </p>
        </Card>
      ) : (
        <Card title="Quotation details">
          <DocumentEditor
            action={createQuotationAction}
            documentType="quotation"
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
              issueDate: today,
              expiryDate: addDays(today, settings?.default_quotation_validity_days ?? 14),
              terms: settings?.default_terms ?? "",
            }}
            hidden={{ returnTo: "/invoicer/quotations" }}
            submitLabel="Save quotation"
          />
        </Card>
      )}
    </div>
  );
}
