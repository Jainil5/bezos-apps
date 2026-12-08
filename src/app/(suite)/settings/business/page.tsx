import { requireOrganization } from "@/server/session";
import { getBusinessProfile, listBranches } from "@/server/repositories/shared";
import {
  createBranchAction,
  setBranchActiveAction,
  updateBusinessSettingsAction,
} from "@/server/actions/shared";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Card, Feedback, Field, PageHeader, StatusBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export const dynamic = "force-dynamic";

const TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export default async function BusinessSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const profile = getBusinessProfile(organization.id);
  const branches = listBranches(organization.id);

  return (
    <div className="stack">
      <PageHeader
        title="Business settings"
        description="Shared by Invoicer, CRM and Reviews AI. Changes apply everywhere."
      />
      <Feedback notice={notice} error={error} />

      <Card title="Business profile">
        <form action={updateBusinessSettingsAction} className="stack">
          <input type="hidden" name="returnTo" value="/settings/business" />
          <div className="form-grid">
            <Field label="Business name" htmlFor="name">
              <input id="name" name="name" className="input" defaultValue={organization.name} required />
            </Field>
            <Field label="Legal name" htmlFor="legalName">
              <input id="legalName" name="legalName" className="input" defaultValue={profile?.legal_name ?? ""} />
            </Field>
            <Field label="Industry" htmlFor="industry">
              <input id="industry" name="industry" className="input" defaultValue={organization.industry ?? ""} />
            </Field>
            <Field label="Country" htmlFor="country">
              <input id="country" name="country" className="input" defaultValue={organization.country ?? ""} />
            </Field>
            <Field label="Currency" htmlFor="currency" hint="3-letter ISO code.">
              <input id="currency" name="currency" className="input" defaultValue={organization.currency} required />
            </Field>
            <Field label="Time zone" htmlFor="timezone">
              <select id="timezone" name="timezone" className="select" defaultValue={organization.timezone}>
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Email" htmlFor="email">
              <input id="email" name="email" type="email" className="input" defaultValue={profile?.email ?? ""} />
            </Field>
            <Field label="Phone" htmlFor="phone">
              <input id="phone" name="phone" className="input" defaultValue={profile?.phone ?? ""} />
            </Field>
          </div>
          <Field label="Address" htmlFor="address">
            <input id="address" name="address" className="input" defaultValue={profile?.address ?? ""} />
          </Field>
          <div className="row">
            <SubmitButton>Save settings</SubmitButton>
          </div>
        </form>
      </Card>

      <Card
        title="Branches"
        description="Optional locations used by review requests and review analytics."
      >
        {branches.length === 0 ? (
          <p className="muted">No branches yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Address</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((branch) => (
                  <tr key={branch.id}>
                    <td>{branch.name}</td>
                    <td>{branch.address ?? "—"}</td>
                    <td>{branch.phone ?? "—"}</td>
                    <td>
                      <StatusBadge status={branch.is_active ? "active" : "inactive"} />
                    </td>
                    <td>
                      <form action={setBranchActiveAction}>
                        <input type="hidden" name="branchId" value={branch.id} />
                        <input type="hidden" name="returnTo" value="/settings/business" />
                        <input
                          type="hidden"
                          name="isActive"
                          value={branch.is_active ? "false" : "true"}
                        />
                        <SubmitButton className="btn btn-ghost btn-sm">
                          {branch.is_active ? "Deactivate" : "Activate"}
                        </SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form action={createBranchAction} className="stack">
          <input type="hidden" name="returnTo" value="/settings/business" />
          <div className="form-grid">
            <Field label="Branch name" htmlFor="branch-name">
              <input id="branch-name" name="name" className="input" required />
            </Field>
            <Field label="Address" htmlFor="branch-address">
              <input id="branch-address" name="address" className="input" />
            </Field>
            <Field label="Phone" htmlFor="branch-phone">
              <input id="branch-phone" name="phone" className="input" />
            </Field>
          </div>
          <div className="row">
            <SubmitButton className="btn btn-secondary">Add branch</SubmitButton>
          </div>
        </form>
      </Card>
    </div>
  );
}
