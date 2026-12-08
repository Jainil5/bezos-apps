import Link from "next/link";
import { listCustomers, type CustomerRow } from "@/server/repositories/shared";
import {
  createCustomerAction,
  importCustomersCsvAction,
  mergeCustomersAction,
} from "@/server/actions/shared";
import { Card, EmptyState, Field } from "./ui";
import { SubmitButton } from "./submit-button";

export function CustomersView({
  organizationId,
  app,
  basePath,
  search,
}: {
  organizationId: string;
  app: "invoicer" | "crm" | "reviews";
  basePath: string;
  search: string;
}) {
  const customers = listCustomers(organizationId, { search: search || undefined, limit: 200 });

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

      <Card
        title={`Customers (${customers.length})`}
        description="Open a customer to see invoices, payments, deals, tasks and reviews in one place."
        actions={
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
        }
      >
        {customers.length === 0 ? (
          <EmptyState
            title="No customers yet"
            description={
              search
                ? "No customer matches that search."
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
      </Card>
    </div>
  );
}
