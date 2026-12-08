import { requireOrganization } from "@/server/session";
import { feedback, type SearchParams } from "@/lib/feedback";
import { ProductsView } from "@/components/products-view";
import { Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function InvoicerProductsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);

  return (
    <div className="stack">
      <PageHeader
        title="Products & Services"
        description="One shared catalog for invoices, deals and review requests."
      />
      <Feedback notice={notice} error={error} />
      <ProductsView
        organizationId={organization.id}
        currency={organization.currency}
        basePath="/invoicer/products"
      />
    </div>
  );
}
