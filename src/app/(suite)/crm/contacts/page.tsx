import { requireOrganization } from "@/server/session";
import { listCompanies, listOrganizationUsers } from "@/server/repositories/shared";
import { listTags } from "@/server/repositories/crm";
import { feedback, query, type SearchParams } from "@/lib/feedback";
import { CustomersView, type CustomerListState } from "@/components/customers-view";
import { Feedback, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const SORTS = ["name", "newest", "oldest"] as const;
const PAGE_SIZE = 25;

export default async function CrmContactsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const params = await searchParams;
  const { notice, error } = feedback(params);

  const sort = SORTS.includes(query(params, "sort") as (typeof SORTS)[number])
    ? (query(params, "sort") as (typeof SORTS)[number])
    : "name";
  const pageNumber = Number.parseInt(query(params, "page") || "1", 10);
  const list: CustomerListState = {
    lifecycleStage: query(params, "stage"),
    status: query(params, "status"),
    tagId: query(params, "tag"),
    companyId: query(params, "company"),
    ownerUserId: query(params, "owner"),
    sort,
    page: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1,
    pageSize: PAGE_SIZE,
  };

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
        list={list}
        filterOptions={{
          tags: listTags(organization.id),
          companies: listCompanies(organization.id),
          owners: listOrganizationUsers(organization.id),
        }}
      />
    </div>
  );
}
