import { requireOrganization } from "@/server/session";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { CustomersView } from "@/components/customers-view";
import { Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CrmContactsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  return (
    <div className="stack">
      <PageHeader
        title="Contacts"
        description="Every contact is the shared customer record used by Invoicer and Reviews AI."
      />
      <Feedback notice={notice} error={error} />
      <CustomersView
        organizationId={organization.id}
        app="crm"
        basePath="/crm/contacts"
        search={query(params, "q")}
      />
    </div>
  );
}
