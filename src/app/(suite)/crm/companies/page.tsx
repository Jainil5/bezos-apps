import Link from "next/link";
import { requireOrganization } from "@/server/session";
import { countCustomers, listCompanies } from "@/server/repositories/shared";
import { createCompanyAction } from "@/server/actions/shared";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const companies = listCompanies(organization.id);

  return (
    <div className="stack">
      <PageHeader
        title="Companies"
        description="Companies group contacts. Customers stay the shared record used by every app."
      />

      <Feedback notice={notice} error={error} />

      <Card title="Add a company">
        <form action={createCompanyAction} className="stack">
          <input type="hidden" name="returnTo" value="/crm/companies" />
          <div className="form-grid">
            <Field label="Name" htmlFor="company-name">
              <input id="company-name" name="name" className="input" required />
            </Field>
            <Field label="Website" htmlFor="company-website">
              <input id="company-website" name="website" className="input" />
            </Field>
            <Field label="Industry" htmlFor="company-industry">
              <input id="company-industry" name="industry" className="input" />
            </Field>
            <Field label="Phone" htmlFor="company-phone">
              <input id="company-phone" name="phone" className="input" />
            </Field>
            <Field label="Email" htmlFor="company-email">
              <input id="company-email" name="email" className="input" type="email" />
            </Field>
          </div>
          <Field label="Address" htmlFor="company-address">
            <input id="company-address" name="address" className="input" />
          </Field>
          <Field label="Notes" htmlFor="company-notes">
            <input id="company-notes" name="notes" className="input" />
          </Field>
          <div className="row">
            <SubmitButton>Add company</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title={`Companies (${companies.length})`}>
        {companies.length === 0 ? (
          <EmptyState title="No companies yet" description="Add a company to group related contacts." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Industry</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Website</th>
                  <th className="num">Contacts</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => (
                  <tr key={company.id}>
                    <td>
                      <Link href={`/crm/companies/${company.id}`}>{company.name}</Link>
                    </td>
                    <td>{company.industry ?? "—"}</td>
                    <td>{company.email ?? "—"}</td>
                    <td>{company.phone ?? "—"}</td>
                    <td>{company.website ?? "—"}</td>
                    <td className="num">
                      {countCustomers(organization.id, { companyId: company.id })}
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
