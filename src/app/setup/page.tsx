import { redirect } from "next/navigation";
import { requireSession } from "@/server/session";
import { setupOrganizationAction } from "@/server/actions/auth";
import { feedback, type SearchParams } from "@/lib/feedback";
import { Feedback, Field } from "@/components/ui";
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

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await requireSession();
  if (session.organization) redirect("/dashboard");
  const { notice, error } = feedback(await searchParams);

  return (
    <div className="auth-shell">
      <div className="auth-card" style={{ maxWidth: "560px" }}>
        <div>
          <h1 style={{ fontSize: "20px" }}>Set up your business</h1>
          <p className="subtle" style={{ marginTop: "6px" }}>
            One workspace holds the shared customers, catalog and settings for all three apps.
          </p>
        </div>

        <Feedback notice={notice} error={error} />

        <form action={setupOrganizationAction} className="stack">
          <div className="form-grid">
            <Field label="Business name" htmlFor="name">
              <input id="name" name="name" className="input" required />
            </Field>
            <Field label="Industry (optional)" htmlFor="industry">
              <input id="industry" name="industry" className="input" placeholder="Cafe, retail, agency…" />
            </Field>
            <Field label="Country (optional)" htmlFor="country">
              <input id="country" name="country" className="input" />
            </Field>
            <Field label="Currency" htmlFor="currency" hint="3-letter ISO code, e.g. USD, INR, EUR.">
              <input id="currency" name="currency" className="input" defaultValue="USD" required />
            </Field>
            <Field label="Time zone" htmlFor="timezone">
              <select id="timezone" name="timezone" className="select" defaultValue="UTC">
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Legal name (optional)" htmlFor="legalName">
              <input id="legalName" name="legalName" className="input" />
            </Field>
            <Field label="Business email (optional)" htmlFor="email">
              <input id="email" name="email" type="email" className="input" />
            </Field>
            <Field label="Phone (optional)" htmlFor="phone">
              <input id="phone" name="phone" className="input" />
            </Field>
          </div>
          <Field label="Address (optional)" htmlFor="address">
            <input id="address" name="address" className="input" />
          </Field>
          <SubmitButton pendingLabel="Creating workspace…">Create workspace</SubmitButton>
        </form>
      </div>
    </div>
  );
}
