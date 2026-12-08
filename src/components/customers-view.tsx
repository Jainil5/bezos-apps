import Link from "next/link";
import {
  countCustomers,
  listCustomers,
  type CustomerQuery,
  type CustomerRow,
} from "@/server/repositories/shared";
import {
  createCustomerAction,
  importCustomersCsvAction,
  mergeCustomersAction,
} from "@/server/actions/shared";
import { Card, EmptyState, Field } from "./ui";
import { SubmitButton } from "./submit-button";

export interface CustomerFilterOptions {
  tags: { id: string; name: string }[];
  companies: { id: string; name: string }[];
  owners: { id: string; display_name: string }[];
}

export interface CustomerListState {
  lifecycleStage: string;
  status: string;
  tagId: string;
  companyId: string;
  ownerUserId: string;
  sort: NonNullable<CustomerQuery["sort"]>;
  page: number;
  pageSize: number;
}

const LIFECYCLE_STAGES = ["prospect", "lead", "customer", "inactive"];
const CONTACT_STATUSES = ["active", "inactive", "blocked"];

function pageHref(basePath: string, state: CustomerListState, search: string, page: number): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (state.lifecycleStage) params.set("stage", state.lifecycleStage);
  if (state.status) params.set("status", state.status);
  if (state.tagId) params.set("tag", state.tagId);
  if (state.companyId) params.set("company", state.companyId);
  if (state.ownerUserId) params.set("owner", state.ownerUserId);
  if (state.sort !== "name") params.set("sort", state.sort);
  params.set("page", String(page));
  return `${basePath}?${params.toString()}`;
}

export function CustomersView({
  organizationId,
  app,
  basePath,
  search,
  list,
  filterOptions,
}: {
  organizationId: string;
  app: "invoicer" | "crm" | "reviews";
  basePath: string;
  search: string;
  /** When present the list is filtered, sorted and paginated instead of showing the first 200. */
  list?: CustomerListState;
  filterOptions?: CustomerFilterOptions;
}) {
  const query: CustomerQuery = list
    ? {
        search: search || undefined,
        lifecycleStage: list.lifecycleStage || undefined,
        status: list.status || undefined,
        tagId: list.tagId || undefined,
        companyId: list.companyId || undefined,
        ownerUserId: list.ownerUserId || undefined,
        sort: list.sort,
        limit: list.pageSize,
        offset: (Math.max(1, list.page) - 1) * list.pageSize,
      }
    : { search: search || undefined, limit: 200 };
  const customers = listCustomers(organizationId, query);
  const total = list ? countCustomers(organizationId, query) : customers.length;
  const pageCount = list ? Math.max(1, Math.ceil(total / list.pageSize)) : 1;
  const page = list ? Math.min(Math.max(1, list.page), pageCount) : 1;

  return (
    <div className="stack">
      <div className="grid grid-2">
        <Card
          title="Add a customer"
          description="Customers are shared across Invoicer, CRM and Reviews AI."
        >
          <form action={createCustomerAction} className="stack">
            <input type="hidden" name="returnTo" value={basePath} />
            <input type="hidden" name="sourceApp" value={app} />
            <div className="form-grid">
              <Field label="Name" htmlFor="customer-name">
                <input id="customer-name" name="name" className="input" required />
              </Field>
              <Field label="Email" htmlFor="customer-email">
                <input id="customer-email" name="email" className="input" type="email" />
              </Field>
              <Field label="Phone" htmlFor="customer-phone">
                <input id="customer-phone" name="phone" className="input" />
              </Field>
              <Field label="Company" htmlFor="customer-company">
                <input id="customer-company" name="companyName" className="input" />
              </Field>
              {filterOptions ? (
                <Field label="Link to company record" htmlFor="customer-company-link">
                  <select id="customer-company-link" name="companyId" className="select" defaultValue="">
                    <option value="">None</option>
                    {filterOptions.companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
            </div>
            <Field label="Notes" htmlFor="customer-notes">
              <input id="customer-notes" name="notes" className="input" />
            </Field>
            <label className="checkbox-row">
              <input type="checkbox" name="allowDuplicates" />
              Create even if a similar customer already exists
            </label>
            <div className="row">
              <SubmitButton>Add customer</SubmitButton>
            </div>
          </form>
        </Card>

        <Card
          title="Import and export"
          description="CSV columns: name, email, phone, company, notes. Existing matches are skipped."
        >
          <form action={importCustomersCsvAction} className="stack">
            <input type="hidden" name="returnTo" value={basePath} />
            <Field label="CSV file" htmlFor="customer-csv">
              <input id="customer-csv" name="file" type="file" accept=".csv,text/csv" className="input" />
            </Field>
            <div className="row">
              <SubmitButton className="btn btn-secondary">Import CSV</SubmitButton>
              <a className="btn btn-ghost" href="/api/exports/customers">
                Export CSV
              </a>
            </div>
          </form>
          {customers.length > 1 ? (
            <form action={mergeCustomersAction} className="stack">
              <input type="hidden" name="returnTo" value={basePath} />
              <p className="subtle">
                Merge a duplicate into the record you want to keep. Every app record moves with it.
              </p>
              <div className="form-grid">
                <Field label="Duplicate to remove" htmlFor="merge-source">
                  <select id="merge-source" name="sourceId" className="select" required>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Record to keep" htmlFor="merge-target">
                  <select id="merge-target" name="targetId" className="select" required>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="row">
                <SubmitButton className="btn btn-danger">Merge customers</SubmitButton>
              </div>
            </form>
          ) : null}
        </Card>
      </div>

      {list && filterOptions ? (
        <Card title="Filters">
          <form method="get" action={basePath} className="row">
            <input
              name="q"
              className="input"
              style={{ maxWidth: "220px" }}
              placeholder="Search contacts"
              defaultValue={search}
              aria-label="Search contacts"
            />
            <select name="stage" className="select" style={{ maxWidth: "160px" }} defaultValue={list.lifecycleStage} aria-label="Lifecycle stage">
              <option value="">Any stage</option>
              {LIFECYCLE_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
            <select name="status" className="select" style={{ maxWidth: "160px" }} defaultValue={list.status} aria-label="Contact status">
              <option value="">Any status</option>
              {CONTACT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
            <select name="tag" className="select" style={{ maxWidth: "160px" }} defaultValue={list.tagId} aria-label="Tag">
              <option value="">Any tag</option>
              {filterOptions.tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
            <select name="company" className="select" style={{ maxWidth: "180px" }} defaultValue={list.companyId} aria-label="Company">
              <option value="">Any company</option>
              {filterOptions.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
            <select name="owner" className="select" style={{ maxWidth: "180px" }} defaultValue={list.ownerUserId} aria-label="Owner">
              <option value="">Any owner</option>
              {filterOptions.owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.display_name}
                </option>
              ))}
            </select>
            <select name="sort" className="select" style={{ maxWidth: "160px" }} defaultValue={list.sort} aria-label="Sort">
              <option value="name">Name A–Z</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
            <button type="submit" className="btn btn-secondary btn-sm">
              Apply
            </button>
            <Link className="btn btn-ghost btn-sm" href={basePath}>
              Clear
            </Link>
          </form>
        </Card>
      ) : null}

      <Card
        title={`Customers (${total})`}
        description="Open a customer to see invoices, payments, deals, tasks and reviews in one place."
        actions={
          list ? null : (
            <form method="get" action={basePath} className="row">
              <input
                name="q"
                className="input"
                style={{ maxWidth: "220px" }}
                placeholder="Search customers"
                defaultValue={search}
                aria-label="Search customers"
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Search
              </button>
            </form>
          )
        }
      >
        {customers.length === 0 ? (
          <EmptyState
            title="No customers yet"
            description={
              search || (list && (list.lifecycleStage || list.status || list.tagId || list.companyId || list.ownerUserId))
                ? "No customer matches those filters."
                : "Add a customer above, or import a CSV file to bring existing records in."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Company</th>
                  <th>Profile</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((customer: CustomerRow) => (
                  <tr key={customer.id}>
                    <td>
                      <Link href={`/crm/contacts/${customer.id}`}>{customer.name}</Link>
                    </td>
                    <td>{customer.email ?? "—"}</td>
                    <td>{customer.phone ?? "—"}</td>
                    <td>{customer.company_name ?? "—"}</td>
                    <td>
                      <Link className="btn btn-ghost btn-sm" href={`/crm/contacts/${customer.id}`}>
                        Customer 360
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {list && pageCount > 1 ? (
          <nav className="pagination" aria-label="Contact pages">
            <span>
              Page {page} of {pageCount}
            </span>
            {page > 1 ? (
              <Link className="btn btn-ghost btn-sm" href={pageHref(basePath, list, search, page - 1)}>
                Previous
              </Link>
            ) : null}
            {page < pageCount ? (
              <Link className="btn btn-ghost btn-sm" href={pageHref(basePath, list, search, page + 1)}>
                Next
              </Link>
            ) : null}
          </nav>
        ) : null}
      </Card>
    </div>
  );
}
