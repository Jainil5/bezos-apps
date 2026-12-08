import { requireOrganization } from "@/server/session";
import { listReviewForms } from "@/server/repositories/reviews";
import { updateReviewsSettingsAction } from "@/server/actions/reviews";
import { getReviewsSettings } from "@/server/services/reviews";
import { feedback, type SearchParams } from "@/lib/feedback";
import { SubmitButton } from "@/components/submit-button";
import { Card, Feedback, Field, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const CHANNELS = ["link", "qr", "email", "whatsapp", "sms", "website", "embedded", "api"];

export default async function ReviewsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { organization } = await requireOrganization();
  const { notice, error } = feedback(await searchParams);
  const settings = getReviewsSettings(organization.id);
  const forms = listReviewForms(organization.id);
  const defaultForm = forms.find((form) => form.is_default === 1) ?? forms[0] ?? null;

  return (
    <div className="stack">
      <PageHeader
        title="Reviews settings"
        description="Defaults for new review requests. Nothing here sends a message."
      />

      <Feedback notice={notice} error={error} />

      <Card title="Request defaults">
        <form action={updateReviewsSettingsAction} className="stack">
          <input type="hidden" name="returnTo" value="/reviews/settings" />
          <div className="form-grid">
            <Field
              label="Default link expiry (days)"
              htmlFor="defaultExpiryDays"
              hint="1 to 365 days"
            >
              <input
                id="defaultExpiryDays"
                name="defaultExpiryDays"
                type="number"
                min={1}
                max={365}
                className="input"
                defaultValue={settings.defaultExpiryDays}
                required
              />
            </Field>
            <Field label="Default channel" htmlFor="defaultChannel" hint="Recorded on the request only">
              <select
                id="defaultChannel"
                name="defaultChannel"
                className="select"
                defaultValue={settings.defaultChannel}
              >
                {CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {channel}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Default source" htmlFor="defaultSource" hint="For example manual or pos">
              <input
                id="defaultSource"
                name="defaultSource"
                className="input"
                defaultValue={settings.defaultSource}
                required
              />
            </Field>
          </div>
          <div className="row">
            <SubmitButton>Save settings</SubmitButton>
          </div>
        </form>
      </Card>

      <Card title="Default form">
        <p className="subtle">
          {defaultForm
            ? `New requests use “${defaultForm.name}” unless another form is chosen.`
            : "No form exists yet. Requests still work — customers see the ratings only."}{" "}
          Manage forms on the <a href="/reviews/forms">Forms & questions</a> page.
        </p>
      </Card>

      <Card title="Consent and communication preferences">
        <p className="subtle">
          Each request can store a consent reference pointing to where the customer’s permission is
          recorded. Opt-out handling, provider policy compliance, retry limits and delivery logs
          arrive with the messaging backend — until then, you are responsible for how links are
          shared.
        </p>
      </Card>

      <Card title="Link security">
        <p className="subtle">
          Review links use a long random token. Only its SHA-256 hash is stored, so a link cannot be
          recovered from the database, and a request accepts exactly one submission. Links can be
          expired or cancelled at any time.
        </p>
      </Card>
    </div>
  );
}
